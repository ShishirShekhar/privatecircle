import { and, eq, sql } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { auditEvents, emailDeliveries, groupMemberships, groups, invitations } from "@/lib/db/schema";
import { extractRequestId } from "@/lib/device-auth";
import { decryptEmailPayload, encryptEmailPayload, sendEmail } from "@/lib/email-outbox";
import { env } from "@/lib/env";
import { MAX_GROUP_MEMBERS, canAddGroupMember } from "@/lib/group-management";
import { hasSameOrigin } from "@/lib/http";
import {
  INVITATION_TTL_MS,
  canManageMembers,
  generateInvitationToken,
  hashInvitationToken,
  normalizeEmail,
} from "@/lib/invitations";
import { consumeLimit } from "@/lib/rate-limit";
import { getSession } from "@/lib/session";

const uuidSchema = z.string().uuid();
const inviteSchema = z.object({
  email: z.string().trim().email().max(254),
  historyAccess: z.enum(["from_join", "all_history"]),
});

export async function POST(request: NextRequest, context: { params: Promise<{ groupId: string }> }) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: "Request origin was not accepted." }, { status: 403 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const { groupId } = await context.params;
  if (!uuidSchema.safeParse(groupId).success) {
    return NextResponse.json({ error: "Invalid group identifier." }, { status: 400 });
  }

  const body = await request.json().catch(() => null);
  const parsed = inviteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Provide a valid email and explicit historyAccess choice." }, { status: 400 });
  }

  const userAllowed = await consumeLimit(`invite:user:${session.userId}`, 30, 60 * 60 * 1000);
  const groupAllowed = await consumeLimit(`invite:group:${groupId}`, 50, 60 * 60 * 1000);
  if (!userAllowed || !groupAllowed) {
    return NextResponse.json({ error: "Too many invitations. Try again later." }, { status: 429, headers: { "retry-after": "3600" } });
  }

  const db = getDb();
  const [membership] = await db
    .select({ role: groupMemberships.role, status: groupMemberships.status, groupName: groups.name, groupStatus: groups.status })
    .from(groupMemberships)
    .innerJoin(groups, eq(groups.id, groupMemberships.groupId))
    .where(and(eq(groupMemberships.groupId, groupId), eq(groupMemberships.userId, session.userId)))
    .limit(1);

  if (!membership || membership.status !== "active" || membership.groupStatus !== "active") {
    return NextResponse.json({ error: "Group not found." }, { status: 404 });
  }
  if (!canManageMembers(membership.role)) {
    return NextResponse.json({ error: "Only the group owner can invite members." }, { status: 403 });
  }

  const [countRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(groupMemberships)
    .where(and(eq(groupMemberships.groupId, groupId), eq(groupMemberships.status, "active")));
  if (!canAddGroupMember(countRow?.count ?? 0)) {
    return NextResponse.json({ error: `Groups are limited to ${MAX_GROUP_MEMBERS} active members.` }, { status: 409 });
  }

  const emailNormalized = normalizeEmail(parsed.data.email);
  const rawToken = generateInvitationToken();
  const tokenHash = hashInvitationToken(rawToken);
  const expiresAt = new Date(Date.now() + INVITATION_TTL_MS);
  const acceptUrl = new URL(`/invitations/${rawToken}`, env.APP_ORIGIN).toString();
  const requestId = extractRequestId(request.headers);

  const [invitation, mail] = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(invitations)
      .values({
        groupId,
        emailNormalized,
        tokenHash,
        historyAccess: parsed.data.historyAccess,
        expiresAt,
      })
      .returning({ id: invitations.id, emailNormalized: invitations.emailNormalized, historyAccess: invitations.historyAccess, expiresAt: invitations.expiresAt });

    const encryptedPayload = encryptEmailPayload({
      to: emailNormalized,
      subject: `Invitation to join ${membership.groupName} on PrivateCircle`,
      text: `You have been invited to join "${membership.groupName}" on PrivateCircle.\nHistory access: ${parsed.data.historyAccess}\nAccept within 24 hours (${expiresAt.toISOString()}) using your Google account for ${emailNormalized}:\n${acceptUrl}`,
    });

    const [delivery] = await tx
      .insert(emailDeliveries)
      .values({
        kind: "group_invitation",
        groupId,
        recipientEmail: emailNormalized,
        dedupeKey: `invite:${created.id}`,
        encryptedPayload,
        expiresAt,
      })
      .returning({ id: emailDeliveries.id, encryptedPayload: emailDeliveries.encryptedPayload });

    await tx.insert(auditEvents).values({
      actorUserId: session.userId,
      groupId,
      action: "member.invited",
      targetType: "invitation",
      targetId: created.id,
      requestId,
      safeMetadata: { historyAccess: parsed.data.historyAccess },
    });

    return [created, delivery];
  });

  const outcome = await sendEmail(decryptEmailPayload(mail.encryptedPayload!));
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

  return NextResponse.json(
    {
      invitation: {
        id: invitation.id,
        email: invitation.emailNormalized,
        historyAccess: invitation.historyAccess,
        expiresAt: invitation.expiresAt.toISOString(),
      },
      emailStatus: outcome.sent ? "sent" : "queued",
    },
    { status: 201, headers: { "cache-control": "no-store" } },
  );
}
