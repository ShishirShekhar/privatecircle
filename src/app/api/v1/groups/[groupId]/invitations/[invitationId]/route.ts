import { and, eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { auditEvents, groupMemberships, groups, invitations } from "@/lib/db/schema";
import { extractRequestId } from "@/lib/device-auth";
import { canRevokeInvitation } from "@/lib/group-management";
import { hasSameOrigin } from "@/lib/http";
import { getSession } from "@/lib/session";

const uuidSchema = z.string().uuid();

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ groupId: string; invitationId: string }> },
) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: "Request origin was not accepted." }, { status: 403 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const { groupId, invitationId } = await context.params;
  if (!uuidSchema.safeParse(groupId).success || !uuidSchema.safeParse(invitationId).success) {
    return NextResponse.json({ error: "Invalid identifier." }, { status: 400 });
  }

  const db = getDb();
  const now = new Date();
  const requestId = extractRequestId(request.headers);

  const result = await db.transaction(async (tx) => {
    const [actor] = await tx
      .select({ role: groupMemberships.role })
      .from(groupMemberships)
      .innerJoin(groups, eq(groups.id, groupMemberships.groupId))
      .where(
        and(
          eq(groupMemberships.groupId, groupId),
          eq(groupMemberships.userId, session.userId),
          eq(groupMemberships.status, "active"),
          eq(groups.status, "active"),
        ),
      )
      .limit(1);
    if (!actor) return { ok: false as const, status: 404, error: "Group not found." };

    const [invitation] = await tx
      .select({ id: invitations.id, acceptedAt: invitations.acceptedAt, revokedAt: invitations.revokedAt })
      .from(invitations)
      .where(and(eq(invitations.id, invitationId), eq(invitations.groupId, groupId)))
      .limit(1);
    if (!invitation) return { ok: false as const, status: 404, error: "Invitation not found." };

    const decision = canRevokeInvitation({
      actorRole: actor.role,
      acceptedAt: invitation.acceptedAt,
      revokedAt: invitation.revokedAt,
    });
    if (!decision.allowed) {
      return {
        ok: false as const,
        status: decision.reason === "not_owner" ? 403 : 409,
        error:
          decision.reason === "not_owner"
            ? "Only the group owner can revoke invitations."
            : decision.reason === "already_accepted"
              ? "This invitation has already been accepted."
              : "This invitation is already revoked.",
      };
    }

    await tx.update(invitations).set({ revokedAt: now }).where(eq(invitations.id, invitationId));

    await tx.insert(auditEvents).values({
      actorUserId: session.userId,
      groupId,
      action: "member.invitation_revoked",
      targetType: "invitation",
      targetId: invitationId,
      requestId,
      safeMetadata: {},
    });

    return { ok: true as const };
  });

  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ status: "revoked", invitationId }, { headers: { "cache-control": "no-store" } });
}
