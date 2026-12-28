import { and, eq, isNull } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { groupMemberships, groups, invitations, users } from "@/lib/db/schema";
import { canManageMembers } from "@/lib/invitations";
import { getSession } from "@/lib/session";

const uuidSchema = z.string().uuid();

export async function GET(_request: NextRequest, context: { params: Promise<{ groupId: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const { groupId } = await context.params;
  if (!uuidSchema.safeParse(groupId).success) {
    return NextResponse.json({ error: "Invalid group identifier." }, { status: 400 });
  }

  const db = getDb();
  const [membership] = await db
    .select({ role: groupMemberships.role, status: groupMemberships.status, groupStatus: groups.status })
    .from(groupMemberships)
    .innerJoin(groups, eq(groups.id, groupMemberships.groupId))
    .where(and(eq(groupMemberships.groupId, groupId), eq(groupMemberships.userId, session.userId)))
    .limit(1);

  if (!membership || membership.status !== "active" || membership.groupStatus !== "active") {
    return NextResponse.json({ error: "Group not found." }, { status: 404 });
  }

  const members = await db
    .select({
      userId: users.id,
      displayName: users.displayName,
      role: groupMemberships.role,
      historyAccess: groupMemberships.historyAccess,
      joinedAt: groupMemberships.joinedAt,
    })
    .from(groupMemberships)
    .innerJoin(users, eq(users.id, groupMemberships.userId))
    .where(and(eq(groupMemberships.groupId, groupId), eq(groupMemberships.status, "active")));

  const pendingInvitations = canManageMembers(membership.role)
    ? await db
        .select({
          id: invitations.id,
          email: invitations.emailNormalized,
          historyAccess: invitations.historyAccess,
          expiresAt: invitations.expiresAt,
          createdAt: invitations.createdAt,
        })
        .from(invitations)
        .where(and(eq(invitations.groupId, groupId), isNull(invitations.acceptedAt), isNull(invitations.revokedAt)))
    : [];

  return NextResponse.json(
    {
      members: members.map((m) => ({
        userId: m.userId,
        displayName: m.displayName,
        role: m.role,
        historyAccess: canManageMembers(membership.role) || m.userId === session.userId ? m.historyAccess : null,
        joinedAt: m.joinedAt.toISOString(),
      })),
      pendingInvitations: pendingInvitations.map((inv) => ({
        id: inv.id,
        email: inv.email,
        historyAccess: inv.historyAccess,
        expiresAt: inv.expiresAt.toISOString(),
        createdAt: inv.createdAt.toISOString(),
      })),
    },
    { headers: { "cache-control": "no-store" } },
  );
}
