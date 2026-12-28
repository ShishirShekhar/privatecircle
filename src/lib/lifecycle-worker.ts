import { and, eq, isNotNull, lte } from "drizzle-orm";
import { ensureTodayDailyCredential } from "@/lib/daily-credential-service";
import type { getDb } from "@/lib/db";
import { emailDeliveries, groups } from "@/lib/db/schema";
import { decryptEmailPayload, sendEmail } from "@/lib/email-outbox";
import { MAX_EMAIL_ATTEMPTS, computeEmailBackoffMs } from "@/lib/invitations";

export type RotationCycleSummary = {
  checked: number;
  created: number;
  alreadyReady: number;
  emailsSent: number;
  emailsQueued: number;
  failedGroups: number;
};

export async function rotateDailyCredentialsForAllGroups(
  db: ReturnType<typeof getDb>,
  now = new Date(),
): Promise<RotationCycleSummary> {
  const activeGroups = await db
    .select({ id: groups.id })
    .from(groups)
    .where(eq(groups.status, "active"));

  const summary: RotationCycleSummary = {
    checked: activeGroups.length,
    created: 0,
    alreadyReady: 0,
    emailsSent: 0,
    emailsQueued: 0,
    failedGroups: 0,
  };

  for (const group of activeGroups) {
    try {
      const result = await ensureTodayDailyCredential(db, group.id, now);
      if (result.status === "created") summary.created += 1;
      else summary.alreadyReady += 1;
      summary.emailsSent += result.emailsSent;
      summary.emailsQueued += result.emailsQueued;
    } catch {
      summary.failedGroups += 1;
    }
  }

  return summary;
}

export type EmailRetrySummary = {
  expired: number;
  sent: number;
  retried: number;
  failed: number;
};

export async function retryPendingEmails(
  db: ReturnType<typeof getDb>,
  now = new Date(),
  batchSize = 20,
): Promise<EmailRetrySummary> {
  const summary: EmailRetrySummary = { expired: 0, sent: 0, retried: 0, failed: 0 };

  // Scrub expired encrypted payloads first so stale daily codes never linger in the DB.
  const expiredRows = await db
    .update(emailDeliveries)
    .set({ status: "expired", encryptedPayload: null })
    .where(and(eq(emailDeliveries.status, "pending"), isNotNull(emailDeliveries.expiresAt), lte(emailDeliveries.expiresAt, now)))
    .returning({ id: emailDeliveries.id });
  summary.expired = expiredRows.length;

  const pending = await db
    .select({
      id: emailDeliveries.id,
      encryptedPayload: emailDeliveries.encryptedPayload,
      attemptCount: emailDeliveries.attemptCount,
    })
    .from(emailDeliveries)
    .where(
      and(
        eq(emailDeliveries.status, "pending"),
        isNotNull(emailDeliveries.encryptedPayload),
        lte(emailDeliveries.nextAttemptAt, now),
      ),
    )
    .limit(batchSize);

  for (const row of pending) {
    const nextAttempts = row.attemptCount + 1;
    let outcome: { sent: true; id: string | null } | { sent: false; reason: string };
    try {
      outcome = await sendEmail(decryptEmailPayload(row.encryptedPayload!));
    } catch {
      outcome = { sent: false, reason: "decrypt_or_send_error" };
    }

    if (outcome.sent) {
      await db
        .update(emailDeliveries)
        .set({
          status: "sent",
          sentAt: now,
          providerMessageId: outcome.id,
          attemptCount: nextAttempts,
          lastErrorCode: null,
          encryptedPayload: null,
        })
        .where(eq(emailDeliveries.id, row.id));
      summary.sent += 1;
    } else if (nextAttempts >= MAX_EMAIL_ATTEMPTS) {
      await db
        .update(emailDeliveries)
        .set({
          status: "failed",
          attemptCount: nextAttempts,
          lastErrorCode: outcome.reason,
          encryptedPayload: null,
        })
        .where(eq(emailDeliveries.id, row.id));
      summary.failed += 1;
    } else {
      const nextAttemptAt = new Date(now.getTime() + computeEmailBackoffMs(nextAttempts));
      await db
        .update(emailDeliveries)
        .set({
          attemptCount: nextAttempts,
          nextAttemptAt,
          lastErrorCode: outcome.reason,
        })
        .where(eq(emailDeliveries.id, row.id));
      summary.retried += 1;
    }
  }

  return summary;
}

export async function runWorkerCycle(db: ReturnType<typeof getDb>, now = new Date()) {
  const rotation = await rotateDailyCredentialsForAllGroups(db, now);
  const email = await retryPendingEmails(db, now);
  return { rotation, email };
}
