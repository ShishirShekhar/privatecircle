import { and, eq, gt, inArray, lte } from "drizzle-orm";
import type { getDb } from "@/lib/db";
import { dailyCredentials, emailDeliveries, groupMemberships, groups, users } from "@/lib/db/schema";
import { codeFingerprint, dailyWindow, generateDailyCode, hashDailyCode } from "@/lib/daily-code";
import { decryptEmailPayload, encryptEmailPayload, sendEmail } from "@/lib/email-outbox";

export type DailyRotationResult = {
  status: "created" | "already_ready";
  localDate: string;
  validUntil: Date;
  emailsSent: number;
  emailsQueued: number;
};

/**
 * Ensures the group has a valid daily credential for the current local calendar date.
 * Never returns the raw daily code; delivers it only via the encrypted email outbox
 * to the group owner and active admins.
 */
export async function ensureTodayDailyCredential(
  db: ReturnType<typeof getDb>,
  groupId: string,
  now = new Date(),
): Promise<DailyRotationResult> {
  const [group] = await db
    .select({ id: groups.id, name: groups.name, timezone: groups.timezone, status: groups.status })
    .from(groups)
    .where(and(eq(groups.id, groupId), eq(groups.status, "active")))
    .limit(1);
  if (!group) throw new Error("Group is missing or inactive.");

  const [existing] = await db
    .select({ id: dailyCredentials.id, localDate: dailyCredentials.localDate, validUntil: dailyCredentials.validUntil })
    .from(dailyCredentials)
    .where(and(eq(dailyCredentials.groupId, groupId), lte(dailyCredentials.validFrom, now), gt(dailyCredentials.validUntil, now)))
    .limit(1);

  if (existing) {
    return {
      status: "already_ready",
      localDate: existing.localDate,
      validUntil: existing.validUntil,
      emailsSent: 0,
      emailsQueued: 0,
    };
  }

  let code = "";
  let fingerprint = "";
  for (let attempt = 0; attempt < 5; attempt++) {
    code = generateDailyCode();
    fingerprint = codeFingerprint(code);
    const [collision] = await db
      .select({ id: dailyCredentials.id })
      .from(dailyCredentials)
      .where(eq(dailyCredentials.fingerprint, fingerprint))
      .limit(1);
    if (!collision) break;
    if (attempt === 4) throw new Error("Could not safely generate a unique daily code.");
  }

  const window = dailyWindow(now, group.timezone);
  const verifier = await hashDailyCode(code);

  const queuedMails = await db.transaction(async (tx) => {
    const [insertedCred] = await tx
      .insert(dailyCredentials)
      .values({
        groupId: group.id,
        localDate: window.localDate,
        timezoneSnapshot: window.timezone,
        validFrom: window.validFrom,
        validUntil: window.validUntil,
        verifier,
        fingerprint,
        status: "current",
      })
      .onConflictDoNothing({ target: [dailyCredentials.groupId, dailyCredentials.localDate] })
      .returning({ id: dailyCredentials.id });

    // If a concurrent call already created today's credential, do not email a different code.
    if (!insertedCred) return null;

    const recipients = await tx
      .select({ userId: users.id, email: users.email })
      .from(groupMemberships)
      .innerJoin(users, eq(users.id, groupMemberships.userId))
      .where(
        and(
          eq(groupMemberships.groupId, group.id),
          eq(groupMemberships.status, "active"),
          inArray(groupMemberships.role, ["owner", "admin"]),
        ),
      );

    const rows: Array<{ id: string; encryptedPayload: string | null }> = [];
    for (const recipient of recipients) {
      const dedupeKey = `daily-code:${group.id}:${window.localDate}:${recipient.userId}`;
      const encryptedPayload = encryptEmailPayload({
        to: recipient.email,
        subject: `Today's access code for ${group.name}`,
        text: `Group: ${group.name}\nDate: ${window.localDate} (${window.timezone})\nCode: ${code}\nExpires: ${window.validUntil.toISOString()}\n\nShare privately with group members. Do not post publicly.`,
      });
      const [inserted] = await tx
        .insert(emailDeliveries)
        .values({
          kind: "daily_group_code",
          groupId: group.id,
          recipientUserId: recipient.userId,
          recipientEmail: recipient.email,
          dedupeKey,
          encryptedPayload,
          expiresAt: window.validUntil,
        })
        .onConflictDoNothing({ target: [emailDeliveries.dedupeKey] })
        .returning({ id: emailDeliveries.id, encryptedPayload: emailDeliveries.encryptedPayload });
      if (inserted) rows.push(inserted);
    }
    return rows;
  });

  if (queuedMails === null) {
    const [winner] = await db
      .select({ localDate: dailyCredentials.localDate, validUntil: dailyCredentials.validUntil })
      .from(dailyCredentials)
      .where(and(eq(dailyCredentials.groupId, group.id), lte(dailyCredentials.validFrom, now), gt(dailyCredentials.validUntil, now)))
      .limit(1);
    return {
      status: "already_ready",
      localDate: winner?.localDate ?? window.localDate,
      validUntil: winner?.validUntil ?? window.validUntil,
      emailsSent: 0,
      emailsQueued: 0,
    };
  }

  let emailsSent = 0;
  let emailsQueued = 0;
  for (const mail of queuedMails) {
    if (!mail.encryptedPayload) continue;
    const outcome = await sendEmail(decryptEmailPayload(mail.encryptedPayload));
    await db
      .update(emailDeliveries)
      .set({
        status: outcome.sent ? "sent" : "pending",
        sentAt: outcome.sent ? new Date() : null,
        providerMessageId: outcome.sent ? outcome.id : null,
        attemptCount: 1,
        lastErrorCode: outcome.sent ? null : outcome.reason,
        encryptedPayload: outcome.sent ? null : mail.encryptedPayload,
      })
      .where(eq(emailDeliveries.id, mail.id));
    if (outcome.sent) emailsSent += 1;
    else emailsQueued += 1;
  }

  return {
    status: "created",
    localDate: window.localDate,
    validUntil: window.validUntil,
    emailsSent,
    emailsQueued,
  };
}
