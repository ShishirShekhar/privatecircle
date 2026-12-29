import { and, eq, inArray, isNull } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import {
  auditEvents,
  deviceGroupGrants,
  devices,
  groupDeviceIdentities,
  groupMemberIdentities,
  groupMemberships,
  groups,
} from "@/lib/db/schema";
import { extractRequestId } from "@/lib/device-auth";
import { env } from "@/lib/env";
import { canUpdateMember } from "@/lib/group-management";
import { hasSameOrigin } from "@/lib/http";
import { canRemoveMember } from "@/lib/invitations";
import { decryptMatrixAccessToken } from "@/lib/matrix-token-crypto";
import { getSession } from "@/lib/session";
import { SynapseAdminClient } from "@/lib/synapse-admin";

const uuidSchema = z.string().uuid();
const patchMemberSchema = z
  .object({
    role: z.enum(["admin", "member"]).optional(),
    historyAccess: z.enum(["from_join", "all_history"]).optional(),
  })
  .refine((v) => v.role !== undefined || v.historyAccess !== undefined, {
    message: "Provide role or historyAccess.",
  });

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ groupId: string; userId: string }> },
) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: "Request origin was not accepted." }, { status: 403 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const { groupId, userId: targetUserId } = await context.params;
  if (!uuidSchema.safeParse(groupId).success || !uuidSchema.safeParse(targetUserId).success) {
    return NextResponse.json({ error: "Invalid identifier." }, { status: 400 });
  }

  const parsed = patchMemberSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Provide a valid role or historyAccess update." }, { status: 400 });
  }

  const db = getDb();
  const requestId = extractRequestId(request.headers);

  const txResult = await db.transaction(async (tx) => {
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

    const [target] = await tx
      .select({ id: groupMemberships.id, role: groupMemberships.role, historyAccess: groupMemberships.historyAccess })
      .from(groupMemberships)
      .where(and(eq(groupMemberships.groupId, groupId), eq(groupMemberships.userId, targetUserId), eq(groupMemberships.status, "active")))
      .limit(1);
    if (!target) return { ok: false as const, status: 404, error: "Active member not found." };

    const decision = canUpdateMember({
      actorRole: actor.role,
      actorUserId: session.userId,
      targetRole: target.role,
      targetUserId,
      nextRole: parsed.data.role,
      nextHistoryAccess: parsed.data.historyAccess,
    });
    if (!decision.allowed) {
      return {
        ok: false as const,
        status: decision.reason === "no_changes" ? 400 : 403,
        error:
          decision.reason === "not_owner"
            ? "Only the group owner can manage member roles and history access."
            : decision.reason === "cannot_change_owner_role"
              ? "Transfer ownership instead of changing the owner's role."
              : "No changes requested.",
      };
    }

    const updates: Partial<typeof groupMemberships.$inferInsert> = {};
    if (parsed.data.role !== undefined) updates.role = parsed.data.role;
    if (parsed.data.historyAccess !== undefined) updates.historyAccess = parsed.data.historyAccess;

    const [updated] = await tx
      .update(groupMemberships)
      .set(updates)
      .where(eq(groupMemberships.id, target.id))
      .returning({
        userId: groupMemberships.userId,
        role: groupMemberships.role,
        historyAccess: groupMemberships.historyAccess,
      });

    await tx.insert(auditEvents).values({
      actorUserId: session.userId,
      groupId,
      action: "member.updated",
      targetType: "user",
      targetId: targetUserId,
      requestId,
      safeMetadata: {
        role: updated.role,
        historyAccess: updated.historyAccess,
      },
    });

    return { ok: true as const, member: updated };
  });

  if (!txResult.ok) return NextResponse.json({ error: txResult.error }, { status: txResult.status });
  return NextResponse.json({ member: txResult.member }, { headers: { "cache-control": "no-store" } });
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ groupId: string; userId: string }> },
) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: "Request origin was not accepted." }, { status: 403 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const { groupId, userId: targetUserId } = await context.params;
  if (!uuidSchema.safeParse(groupId).success || !uuidSchema.safeParse(targetUserId).success) {
    return NextResponse.json({ error: "Invalid identifier." }, { status: 400 });
  }

  const db = getDb();
  const now = new Date();
  const requestId = extractRequestId(request.headers);

  const txResult = await db.transaction(async (tx) => {
    const [actor] = await tx
      .select({ role: groupMemberships.role, matrixRoomId: groups.matrixRoomId })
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

    const [target] = await tx
      .select({ id: groupMemberships.id, role: groupMemberships.role })
      .from(groupMemberships)
      .where(and(eq(groupMemberships.groupId, groupId), eq(groupMemberships.userId, targetUserId), eq(groupMemberships.status, "active")))
      .limit(1);
    if (!target) return { ok: false as const, status: 404, error: "Active member not found." };

    const decision = canRemoveMember({
      actorRole: actor.role,
      actorUserId: session.userId,
      targetRole: target.role,
      targetUserId,
    });
    if (!decision.allowed) return { ok: false as const, status: 403, error: "Cannot remove this member." };

    await tx
      .update(groupMemberships)
      .set({ status: "removed", removedAt: now })
      .where(eq(groupMemberships.id, target.id));

    const targetDevices = await tx.select({ id: devices.id }).from(devices).where(eq(devices.userId, targetUserId));
    if (targetDevices.length > 0) {
      await tx
        .update(deviceGroupGrants)
        .set({ revokedAt: now })
        .where(
          and(
            eq(deviceGroupGrants.groupId, groupId),
            inArray(deviceGroupGrants.deviceId, targetDevices.map((d) => d.id)),
            isNull(deviceGroupGrants.revokedAt),
          ),
        );
    }

    const [memberIdentity] = await tx
      .select({ id: groupMemberIdentities.id, matrixUserId: groupMemberIdentities.matrixUserId })
      .from(groupMemberIdentities)
      .where(and(eq(groupMemberIdentities.groupId, groupId), eq(groupMemberIdentities.userId, targetUserId)))
      .limit(1);

    if (memberIdentity) {
      await tx
        .update(groupMemberIdentities)
        .set({ revokedAt: now, status: "revoked" })
        .where(eq(groupMemberIdentities.id, memberIdentity.id));
      await tx
        .update(groupDeviceIdentities)
        .set({ revokedAt: now, encryptedAccessToken: null, status: "revoked" })
        .where(and(eq(groupDeviceIdentities.identityId, memberIdentity.id), isNull(groupDeviceIdentities.revokedAt)));
    }

    const [ownerDeviceIdentity] = await tx
      .select({ encryptedAccessToken: groupDeviceIdentities.encryptedAccessToken })
      .from(groupDeviceIdentities)
      .innerJoin(groupMemberIdentities, eq(groupMemberIdentities.id, groupDeviceIdentities.identityId))
      .where(
        and(
          eq(groupMemberIdentities.groupId, groupId),
          eq(groupMemberIdentities.userId, session.userId),
          eq(groupDeviceIdentities.status, "provisioned"),
          isNull(groupDeviceIdentities.revokedAt),
        ),
      )
      .limit(1);

    await tx.insert(auditEvents).values({
      actorUserId: session.userId,
      groupId,
      action: "member.removed",
      targetType: "user",
      targetId: targetUserId,
      requestId,
      safeMetadata: { matrixIdentityRevoked: Boolean(memberIdentity) },
    });

    return {
      ok: true as const,
      matrixRoomId: actor.matrixRoomId,
      targetMatrixUserId: memberIdentity?.matrixUserId ?? null,
      ownerEncryptedToken: ownerDeviceIdentity?.encryptedAccessToken ?? null,
    };
  });

  if (!txResult.ok) return NextResponse.json({ error: txResult.error }, { status: txResult.status });

  // Best-effort Matrix room kick (using owner's token, no admin bot in room) + user deactivation.
  if (env.SYNAPSE_INTERNAL_URL && env.SYNAPSE_ADMIN_TOKEN && txResult.targetMatrixUserId) {
    const synapse = new SynapseAdminClient({
      baseUrl: env.SYNAPSE_INTERNAL_URL,
      serverName: env.SYNAPSE_SERVER_NAME,
      adminToken: env.SYNAPSE_ADMIN_TOKEN,
    });
    if (txResult.matrixRoomId && txResult.ownerEncryptedToken && env.MATRIX_TOKEN_ENCRYPTION_KEY) {
      try {
        const kickerAccessToken = decryptMatrixAccessToken(
          txResult.ownerEncryptedToken,
          env.MATRIX_TOKEN_ENCRYPTION_KEY,
          env.MATRIX_TOKEN_ENCRYPTION_KEY_ID,
        );
        await synapse.kickFromRoom({
          kickerAccessToken,
          roomId: txResult.matrixRoomId,
          targetMatrixUserId: txResult.targetMatrixUserId,
          reason: "Removed by group owner",
        });
      } catch {
        // Deactivation below still revokes all upstream devices and tokens.
      }
    }
    await synapse.deactivateMatrixUser(txResult.targetMatrixUserId).catch(() => undefined);
  }

  return NextResponse.json({ status: "removed", userId: targetUserId });
}
