import { and, eq, sql } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { auditEvents, groupMemberships, groups } from "@/lib/db/schema";
import { extractRequestId } from "@/lib/device-auth";
import { canTransferOwnership } from "@/lib/group-management";
import { hasSameOrigin } from "@/lib/http";
import { getSession } from "@/lib/session";

const uuidSchema = z.string().uuid();
const transferSchema = z.object({
  targetUserId: z.string().uuid(),
  confirmName: z.string().trim().min(1).max(80),
});

export async function POST(request: NextRequest, context: { params: Promise<{ groupId: string }> }) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: "Request origin was not accepted." }, { status: 403 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const { groupId } = await context.params;
  if (!uuidSchema.safeParse(groupId).success) {
    return NextResponse.json({ error: "Invalid group identifier." }, { status: 400 });
  }

  const parsed = transferSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Select a member and type the exact group name to confirm." }, { status: 400 });
  }

  const db = getDb();
  const requestId = extractRequestId(request.headers);

  const result = await db.transaction(async (tx) => {
    await tx.execute(sql`select id from groups where id = ${groupId} for update`);

    const [actor] = await tx
      .select({ membershipId: groupMemberships.id, role: groupMemberships.role, groupStatus: groups.status, groupName: groups.name })
      .from(groupMemberships)
      .innerJoin(groups, eq(groups.id, groupMemberships.groupId))
      .where(and(eq(groupMemberships.groupId, groupId), eq(groupMemberships.userId, session.userId), eq(groupMemberships.status, "active")))
      .limit(1);
    if (!actor) return { ok: false as const, status: 404, error: "Group not found." };

    const [target] = await tx
      .select({ membershipId: groupMemberships.id, status: groupMemberships.status })
      .from(groupMemberships)
      .where(and(eq(groupMemberships.groupId, groupId), eq(groupMemberships.userId, parsed.data.targetUserId), eq(groupMemberships.status, "active")))
      .limit(1);

    const decision = canTransferOwnership({
      actorRole: actor.role,
      actorUserId: session.userId,
      groupStatus: actor.groupStatus,
      groupName: actor.groupName,
      confirmName: parsed.data.confirmName,
      targetUserId: parsed.data.targetUserId,
      targetStatus: target?.status ?? null,
    });

    if (!decision.allowed) {
      const status = decision.reason === "not_owner" ? 403 : decision.reason === "group_unavailable" ? 423 : 400;
      const error =
        decision.reason === "not_owner"
          ? "Only the group owner can transfer ownership."
          : decision.reason === "confirmation_mismatch"
            ? "Confirmation name does not match the group name."
            : decision.reason === "group_unavailable"
              ? "Group is not active."
              : "Select another active member to receive ownership.";
      return { ok: false as const, status, error };
    }

    await tx.update(groupMemberships).set({ role: "admin" }).where(eq(groupMemberships.id, actor.membershipId));
    await tx.update(groupMemberships).set({ role: "owner" }).where(eq(groupMemberships.id, target!.membershipId));
    await tx.update(groups).set({ ownerUserId: parsed.data.targetUserId }).where(eq(groups.id, groupId));

    await tx.insert(auditEvents).values({
      actorUserId: session.userId,
      groupId,
      action: "group.ownership_transferred",
      targetType: "user",
      targetId: parsed.data.targetUserId,
      requestId,
      safeMetadata: { previousOwnerUserId: session.userId },
    });

    return { ok: true as const, newOwnerUserId: parsed.data.targetUserId };
  });

  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ status: "transferred", newOwnerUserId: result.newOwnerUserId }, { headers: { "cache-control": "no-store" } });
}
