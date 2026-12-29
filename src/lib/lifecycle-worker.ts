import { and, eq, inArray, isNotNull, isNull, lte } from "drizzle-orm";
import { ensureTodayDailyCredential } from "@/lib/daily-credential-service";
import type { getDb } from "@/lib/db";
import {
  auditEvents,
  dailyCredentials,
  deviceGroupGrants,
  emailDeliveries,
  groupDeviceIdentities,
  groupMemberIdentities,
  groupMemberships,
  groups,
  invitations,
  users,
} from "@/lib/db/schema";
import { decryptEmailPayload, encryptEmailPayload, sendEmail } from "@/lib/email-outbox";
import { env } from "@/lib/env";
import { evaluateInactivityAction } from "@/lib/inactivity-lifecycle";
import { MAX_EMAIL_ATTEMPTS, computeEmailBackoffMs } from "@/lib/invitations";
import { SynapseAdminClient } from "@/lib/synapse-admin";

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

export type InactivitySweepSummary = {
  checked: number;
  warned: number;
  locked: number;
  permanentlyDeleted: number;
  failedGroups: number;
};

async function queueLeaderEmails(
  db: ReturnType<typeof getDb>,
  input: { groupId: string; kind: string; dedupePrefix: string; subject: string; text: string },
) {
  const leaders = await db
    .select({ userId: users.id, email: users.email })
    .from(groupMemberships)
    .innerJoin(users, eq(users.id, groupMemberships.userId))
    .where(
      and(
        eq(groupMemberships.groupId, input.groupId),
        eq(groupMemberships.status, "active"),
        inArray(groupMemberships.role, ["owner", "admin"]),
      ),
    );
  for (const leader of leaders) {
    const encryptedPayload = encryptEmailPayload({ to: leader.email, subject: input.subject, text: input.text });
    await db
      .insert(emailDeliveries)
      .values({
        kind: input.kind,
        groupId: input.groupId,
        recipientUserId: leader.userId,
        recipientEmail: leader.email,
        dedupeKey: `${input.dedupePrefix}:${leader.userId}`,
        encryptedPayload,
      })
      .onConflictDoNothing({ target: [emailDeliveries.dedupeKey] });
  }
}

export async function processInactivityLifecycle(
  db: ReturnType<typeof getDb>,
  now = new Date(),
): Promise<InactivitySweepSummary> {
  const rows = await db
    .select({
      id: groups.id,
      name: groups.name,
      status: groups.status,
      createdAt: groups.createdAt,
      lastMessageAt: groups.lastMessageAt,
      warningSentAt: groups.warningSentAt,
      restoreUntil: groups.restoreUntil,
    })
    .from(groups)
    .where(inArray(groups.status, ["active", "deletion_pending"]));

  const summary: InactivitySweepSummary = {
    checked: rows.length,
    warned: 0,
    locked: 0,
    permanentlyDeleted: 0,
    failedGroups: 0,
  };

  for (const group of rows) {
    try {
      const action = evaluateInactivityAction(group, now);
      if (action.kind === "none") continue;

      if (action.kind === "send_warning") {
        await db
          .update(groups)
          .set({ warningSentAt: now, scheduledDeletionAt: action.scheduledDeletionAt })
          .where(and(eq(groups.id, group.id), eq(groups.status, "active"), isNull(groups.warningSentAt)));
        await queueLeaderEmails(db, {
          groupId: group.id,
          kind: "inactivity_warning",
          dedupePrefix: `inactivity-warn:${group.id}:${action.scheduledDeletionAt.toISOString().slice(0, 10)}`,
          subject: `Inactivity warning for ${group.name}`,
          text: `No messages have been sent in "${group.name}" for 30 days.\nAccess will be locked on ${action.scheduledDeletionAt.toISOString()} (15 days from warning), followed by a 14-day restore window before permanent deletion.\nSend any message in the group to reset the inactivity timer.`,
        });
        summary.warned += 1;
      } else if (action.kind === "start_deletion") {
        await db.transaction(async (tx) => {
          await tx
            .update(groups)
            .set({ status: "deletion_pending", deletionStartedAt: now, restoreUntil: action.restoreUntil })
            .where(and(eq(groups.id, group.id), eq(groups.status, "active")));
          await tx
            .update(deviceGroupGrants)
            .set({ revokedAt: now })
            .where(and(eq(deviceGroupGrants.groupId, group.id), isNull(deviceGroupGrants.revokedAt)));
          await tx.insert(auditEvents).values({
            groupId: group.id,
            action: "group.inactivity_deletion_started",
            targetType: "group",
            targetId: group.id,
            requestId: `worker:${now.toISOString()}`,
            safeMetadata: { restoreUntil: action.restoreUntil.toISOString() },
          });
        });
        await queueLeaderEmails(db, {
          groupId: group.id,
          kind: "group_deletion",
          dedupePrefix: `inactivity-lock:${group.id}:${now.toISOString().slice(0, 10)}`,
          subject: `${group.name} has been locked for inactivity`,
          text: `No messages were sent in "${group.name}" for 45 days. Access is now disabled.\nThe group owner can restore it until ${action.restoreUntil.toISOString()}. After that, it will be permanently deleted.`,
        });
        summary.locked += 1;
      } else if (action.kind === "permanently_delete") {
        const matrixIdentities = await db
          .select({ id: groupMemberIdentities.id, matrixUserId: groupMemberIdentities.matrixUserId })
          .from(groupMemberIdentities)
          .where(eq(groupMemberIdentities.groupId, group.id));

        await db.transaction(async (tx) => {
          await tx.delete(deviceGroupGrants).where(eq(deviceGroupGrants.groupId, group.id));
          await tx.delete(dailyCredentials).where(eq(dailyCredentials.groupId, group.id));
          await tx.delete(invitations).where(eq(invitations.groupId, group.id));
          if (matrixIdentities.length > 0) {
            await tx
              .delete(groupDeviceIdentities)
              .where(inArray(groupDeviceIdentities.identityId, matrixIdentities.map((i) => i.id)));
            await tx.delete(groupMemberIdentities).where(eq(groupMemberIdentities.groupId, group.id));
          }
          await tx
            .update(groups)
            .set({ status: "deleted", deletedAt: now, matrixRoomId: null })
            .where(eq(groups.id, group.id));
          await tx.insert(auditEvents).values({
            groupId: group.id,
            action: "group.permanently_deleted",
            targetType: "group",
            targetId: group.id,
            requestId: `worker:${now.toISOString()}`,
            safeMetadata: { matrixIdentitiesRemoved: matrixIdentities.length },
          });
        });

        if (env.SYNAPSE_INTERNAL_URL && env.SYNAPSE_ADMIN_TOKEN && matrixIdentities.length > 0) {
          const synapse = new SynapseAdminClient({
            baseUrl: env.SYNAPSE_INTERNAL_URL,
            serverName: env.SYNAPSE_SERVER_NAME,
            adminToken: env.SYNAPSE_ADMIN_TOKEN,
          });
          await Promise.allSettled(matrixIdentities.map((i) => synapse.deactivateMatrixUser(i.matrixUserId)));
        }
        summary.permanentlyDeleted += 1;
      }
    } catch {
      summary.failedGroups += 1;
    }
  }

  return summary;
}

export async function runWorkerCycle(db: ReturnType<typeof getDb>, now = new Date()) {
  const rotation = await rotateDailyCredentialsForAllGroups(db, now);
  const inactivity = await processInactivityLifecycle(db, now);
  const email = await retryPendingEmails(db, now);
  return { rotation, inactivity, email };
}
