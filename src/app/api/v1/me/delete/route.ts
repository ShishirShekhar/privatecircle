import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { canDeleteAccount } from "@/lib/account";
import { getDb } from "@/lib/db";
import {
  auditEvents,
  deviceGroupGrants,
  devices,
  groupDeviceIdentities,
  groupMemberIdentities,
  groupMemberships,
  groups,
  sessions,
  users,
} from "@/lib/db/schema";
import { DEVICE_COOKIE_NAME, extractRequestId } from "@/lib/device-auth";
import { env } from "@/lib/env";
import { hasSameOrigin } from "@/lib/http";
import { getSession } from "@/lib/session";
import { SynapseAdminClient } from "@/lib/synapse-admin";

const deleteSchema = z.object({ confirmEmail: z.string().trim().email().max(254) });

export async function DELETE(request: NextRequest) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: "Request origin was not accepted." }, { status: 403 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const parsed = deleteSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Type your verified Google email to confirm account deletion." }, { status: 400 });
  }

  const db = getDb();
  const now = new Date();
  const requestId = extractRequestId(request.headers);

  const txResult = await db.transaction(async (tx) => {
    const [user] = await tx
      .select({ id: users.id, email: users.email, status: users.status })
      .from(users)
      .where(eq(users.id, session.userId))
      .limit(1);
    if (!user || user.status !== "active") {
      return { ok: false as const, status: 404, error: "Account not found." };
    }

    const [ownedCountRow] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(groups)
      .where(and(eq(groups.ownerUserId, session.userId), inArray(groups.status, ["active", "deletion_pending"])));

    const decision = canDeleteAccount({
      ownedBlockingGroupCount: ownedCountRow?.count ?? 0,
      confirmEmail: parsed.data.confirmEmail,
      accountEmail: user.email,
    });
    if (!decision.allowed) {
      return {
        ok: false as const,
        status: decision.reason === "owns_active_groups" ? 409 : 400,
        error:
          decision.reason === "owns_active_groups"
            ? "Transfer ownership or delete all groups you own before deleting your account."
            : "Confirmation email does not match your account email.",
      };
    }

    const userDevices = await tx.select({ id: devices.id }).from(devices).where(eq(devices.userId, session.userId));
    if (userDevices.length > 0) {
      await tx
        .update(deviceGroupGrants)
        .set({ revokedAt: now })
        .where(and(inArray(deviceGroupGrants.deviceId, userDevices.map((d) => d.id)), isNull(deviceGroupGrants.revokedAt)));
    }

    const identities = await tx
      .select({ id: groupMemberIdentities.id, matrixUserId: groupMemberIdentities.matrixUserId })
      .from(groupMemberIdentities)
      .where(eq(groupMemberIdentities.userId, session.userId));

    if (identities.length > 0) {
      await tx
        .update(groupDeviceIdentities)
        .set({ revokedAt: now, encryptedAccessToken: null, status: "revoked" })
        .where(inArray(groupDeviceIdentities.identityId, identities.map((i) => i.id)));
      await tx
        .update(groupMemberIdentities)
        .set({ revokedAt: now, status: "revoked" })
        .where(inArray(groupMemberIdentities.id, identities.map((i) => i.id)));
    }

    await tx
      .update(groupMemberships)
      .set({ status: "removed", removedAt: now })
      .where(and(eq(groupMemberships.userId, session.userId), eq(groupMemberships.status, "active")));
    await tx.update(devices).set({ revokedAt: now }).where(and(eq(devices.userId, session.userId), isNull(devices.revokedAt)));
    await tx.update(sessions).set({ revokedAt: now }).where(and(eq(sessions.userId, session.userId), isNull(sessions.revokedAt)));
    await tx
      .update(users)
      .set({
        status: "deleted",
        deletedAt: now,
        updatedAt: now,
        displayName: "Deleted member",
        googleAvatarUrl: null,
      })
      .where(eq(users.id, session.userId));

    await tx.insert(auditEvents).values({
      actorUserId: session.userId,
      action: "account.deleted",
      targetType: "user",
      targetId: session.userId,
      requestId,
      safeMetadata: { matrixIdentitiesRevoked: identities.length },
    });

    return { ok: true as const, identities };
  });

  if (!txResult.ok) return NextResponse.json({ error: txResult.error }, { status: txResult.status });

  if (env.SYNAPSE_INTERNAL_URL && env.SYNAPSE_ADMIN_TOKEN && txResult.identities.length > 0) {
    const synapse = new SynapseAdminClient({
      baseUrl: env.SYNAPSE_INTERNAL_URL,
      serverName: env.SYNAPSE_SERVER_NAME,
      adminToken: env.SYNAPSE_ADMIN_TOKEN,
    });
    await Promise.allSettled(txResult.identities.map((i) => synapse.deactivateMatrixUser(i.matrixUserId)));
  }

  const response = NextResponse.json({ status: "deleted" });
  response.cookies.delete("pc_session");
  response.cookies.delete(DEVICE_COOKIE_NAME);
  return response;
}
