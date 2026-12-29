import { and, eq, isNull, sql } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { auditEvents, groupMemberships, groups, invitations, users } from "@/lib/db/schema";
import { extractRequestId } from "@/lib/device-auth";
import { canAddGroupMember } from "@/lib/group-management";
import { hasSameOrigin } from "@/lib/http";
import { canAcceptInvitation, hashInvitationToken } from "@/lib/invitations";
import { getSession } from "@/lib/session";

export async function POST(request: NextRequest, context: { params: Promise<{ token: string }> }) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: "Request origin was not accepted." }, { status: 403 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const { token } = await context.params;
  if (!token || token.length < 20 || token.length > 128) {
    return NextResponse.json({ error: "Invitation token is invalid." }, { status: 400 });
  }

  const db = getDb();
  const [user] = await db
    .select({ id: users.id, emailNormalized: users.emailNormalized, emailVerified: users.emailVerified })
    .from(users)
    .where(eq(users.id, session.userId))
    .limit(1);
  if (!user) return NextResponse.json({ error: "Account not found." }, { status: 401 });

  const tokenHash = hashInvitationToken(token);
  const now = new Date();
  const requestId = extractRequestId(request.headers);

  const outcome = await db.transaction(async (tx) => {
    const [invitation] = await tx
      .select({
        id: invitations.id,
        groupId: invitations.groupId,
        emailNormalized: invitations.emailNormalized,
        historyAccess: invitations.historyAccess,
        expiresAt: invitations.expiresAt,
        acceptedAt: invitations.acceptedAt,
        revokedAt: invitations.revokedAt,
      })
      .from(invitations)
      .where(eq(invitations.tokenHash, tokenHash))
      .limit(1);

    const decision = canAcceptInvitation({
      invitation: invitation ?? null,
      userEmailNormalized: user.emailNormalized,
      emailVerified: user.emailVerified,
      now,
    });
    if (!decision.allowed) return { ok: false as const, reason: decision.reason };

    const [group] = await tx
      .select({ id: groups.id, status: groups.status })
      .from(groups)
      .where(eq(groups.id, invitation!.groupId))
      .limit(1);
    if (!group || group.status !== "active") return { ok: false as const, reason: "group_unavailable" as const };

    // Serialize member-cap check on the group row so concurrent accepts cannot exceed 100 members.
    await tx.execute(sql`select id from groups where id = ${invitation!.groupId} for update`);
    const [countRow] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(groupMemberships)
      .where(and(eq(groupMemberships.groupId, invitation!.groupId), eq(groupMemberships.status, "active")));
    if (!canAddGroupMember(countRow?.count ?? 0)) {
      return { ok: false as const, reason: "member_cap_reached" as const };
    }

    await tx
      .update(invitations)
      .set({ acceptedAt: now })
      .where(and(eq(invitations.id, invitation!.id), isNull(invitations.acceptedAt), isNull(invitations.revokedAt)));

    await tx
      .insert(groupMemberships)
      .values({
        groupId: invitation!.groupId,
        userId: user.id,
        role: "member",
        status: "active",
        historyAccess: invitation!.historyAccess,
        joinedAt: now,
      })
      .onConflictDoNothing();

    await tx.insert(auditEvents).values({
      actorUserId: user.id,
      groupId: invitation!.groupId,
      action: "member.invitation_accepted",
      targetType: "invitation",
      targetId: invitation!.id,
      requestId,
      safeMetadata: { historyAccess: invitation!.historyAccess },
    });

    return { ok: true as const, groupId: invitation!.groupId, historyAccess: invitation!.historyAccess };
  });

  if (!outcome.ok) {
    const status = outcome.reason === "not_found" ? 404 : outcome.reason === "expired" ? 410 : outcome.reason === "already_accepted" || outcome.reason === "member_cap_reached" ? 409 : outcome.reason === "group_unavailable" ? 423 : 403;
    return NextResponse.json({ error: "Invitation cannot be accepted.", code: outcome.reason }, { status });
  }

  return NextResponse.json({ status: "accepted", groupId: outcome.groupId, historyAccess: outcome.historyAccess });
}
