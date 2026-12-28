import { and, eq, isNull } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { auditEvents, deviceGroupGrants, devices, groupDeviceIdentities, groupMemberIdentities } from "@/lib/db/schema";
import { DEVICE_COOKIE_NAME, extractRequestId, hashDeviceCookie } from "@/lib/device-auth";
import { env } from "@/lib/env";
import { hasSameOrigin } from "@/lib/http";
import { getSession } from "@/lib/session";
import { SynapseAdminClient } from "@/lib/synapse-admin";

const uuidSchema = z.string().uuid();

export async function DELETE(request: NextRequest, context: { params: Promise<{ deviceId: string }> }) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: "Request origin was not accepted." }, { status: 403 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const { deviceId } = await context.params;
  if (!uuidSchema.safeParse(deviceId).success) {
    return NextResponse.json({ error: "Invalid device identifier." }, { status: 400 });
  }

  const db = getDb();
  const now = new Date();
  const requestId = extractRequestId(request.headers);

  const result = await db.transaction(async (tx) => {
    const [target] = await tx
      .select({ id: devices.id, cookieHash: devices.cookieHash, revokedAt: devices.revokedAt })
      .from(devices)
      .where(and(eq(devices.id, deviceId), eq(devices.userId, session.userId)))
      .limit(1);
    if (!target) return null;

    if (!target.revokedAt) {
      await tx.update(devices).set({ revokedAt: now }).where(eq(devices.id, deviceId));
    }

    await tx
      .update(deviceGroupGrants)
      .set({ revokedAt: now })
      .where(and(eq(deviceGroupGrants.deviceId, deviceId), isNull(deviceGroupGrants.revokedAt)));

    const matrixDevices = await tx
      .select({ id: groupDeviceIdentities.id, matrixUserId: groupMemberIdentities.matrixUserId, matrixDeviceId: groupDeviceIdentities.matrixDeviceId })
      .from(groupDeviceIdentities)
      .innerJoin(groupMemberIdentities, eq(groupMemberIdentities.id, groupDeviceIdentities.identityId))
      .where(and(eq(groupDeviceIdentities.deviceId, deviceId), isNull(groupDeviceIdentities.revokedAt)));

    await tx
      .update(groupDeviceIdentities)
      .set({ revokedAt: now, encryptedAccessToken: null, status: "revoked" })
      .where(and(eq(groupDeviceIdentities.deviceId, deviceId), isNull(groupDeviceIdentities.revokedAt)));

    await tx.insert(auditEvents).values({
      actorUserId: session.userId,
      action: "device.revoked",
      targetType: "device",
      targetId: deviceId,
      requestId,
      safeMetadata: { matrixDevicesRevoked: matrixDevices.length },
    });

    return { matrixDevices };
  });

  if (!result) return NextResponse.json({ error: "Device not found." }, { status: 404 });

  // Best-effort Synapse device revocation so upstream Matrix tokens stop working too.
  if (env.SYNAPSE_INTERNAL_URL && env.SYNAPSE_ADMIN_TOKEN && result.matrixDevices.length > 0) {
    const synapse = new SynapseAdminClient({
      baseUrl: env.SYNAPSE_INTERNAL_URL,
      serverName: env.SYNAPSE_SERVER_NAME,
      adminToken: env.SYNAPSE_ADMIN_TOKEN,
    });
    await Promise.allSettled(
      result.matrixDevices.map((entry) =>
        synapse.deleteMatrixDevice({ matrixUserId: entry.matrixUserId, matrixDeviceId: entry.matrixDeviceId }),
      ),
    );
  }

  const response = NextResponse.json({ deviceId, status: "revoked" });
  const activeCookie = request.cookies.get(DEVICE_COOKIE_NAME)?.value;
  if (activeCookie) {
    const [stillCurrent] = await db
      .select({ id: devices.id })
      .from(devices)
      .where(and(eq(devices.id, deviceId), eq(devices.userId, session.userId), eq(devices.cookieHash, hashDeviceCookie(activeCookie))))
      .limit(1);
    if (stillCurrent) response.cookies.delete(DEVICE_COOKIE_NAME);
  }
  return response;
}
