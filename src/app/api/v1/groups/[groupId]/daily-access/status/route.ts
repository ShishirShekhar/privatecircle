import { and, desc, eq, gt, isNull, lte } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { dailyCredentials, deviceGroupGrants, groupDeviceIdentities, groupMemberIdentities, groupMemberships, groups } from "@/lib/db/schema";
import { DEVICE_COOKIE_NAME, deriveDeviceStatus, deriveGroupGateStatus, getCurrentDevice } from "@/lib/device-auth";
import { getSession } from "@/lib/session";

const uuidSchema = z.string().uuid();

export async function GET(request: NextRequest, context: { params: Promise<{ groupId: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const { groupId } = await context.params;
  if (!uuidSchema.safeParse(groupId).success) {
    return NextResponse.json({ error: "Invalid group identifier." }, { status: 400 });
  }

  const db = getDb();
  const [membership] = await db
    .select({ role: groupMemberships.role, status: groupMemberships.status, groupStatus: groups.status, matrixRoomId: groups.matrixRoomId, timezone: groups.timezone })
    .from(groupMemberships)
    .innerJoin(groups, eq(groups.id, groupMemberships.groupId))
    .where(and(eq(groupMemberships.groupId, groupId), eq(groupMemberships.userId, session.userId)))
    .limit(1);

  if (!membership || membership.status !== "active" || membership.groupStatus !== "active") {
    return NextResponse.json({ error: "Group not found." }, { status: 404 });
  }

  const device = await getCurrentDevice(db, session.userId, request.cookies.get(DEVICE_COOKIE_NAME)?.value);
  const deviceStatus = device ? deriveDeviceStatus(device) : "unregistered";

  let identityReady = false;
  if (device) {
    const [identity] = await db
      .select({ id: groupDeviceIdentities.id, encryptedAccessToken: groupDeviceIdentities.encryptedAccessToken })
      .from(groupDeviceIdentities)
      .innerJoin(groupMemberIdentities, eq(groupMemberIdentities.id, groupDeviceIdentities.identityId))
      .where(
        and(
          eq(groupMemberIdentities.groupId, groupId),
          eq(groupMemberIdentities.userId, session.userId),
          eq(groupMemberIdentities.status, "provisioned"),
          isNull(groupMemberIdentities.revokedAt),
          eq(groupDeviceIdentities.deviceId, device.id),
          eq(groupDeviceIdentities.status, "provisioned"),
          isNull(groupDeviceIdentities.revokedAt),
        ),
      )
      .limit(1);
    identityReady = Boolean(identity?.encryptedAccessToken);
  }

  const now = new Date();
  const [credential] = await db
    .select({ id: dailyCredentials.id, localDate: dailyCredentials.localDate, validUntil: dailyCredentials.validUntil })
    .from(dailyCredentials)
    .where(and(eq(dailyCredentials.groupId, groupId), lte(dailyCredentials.validFrom, now), gt(dailyCredentials.validUntil, now)))
    .limit(1);

  let hasActiveGrant = false;
  let hasExpiredGrantForCurrent = false;
  if (device && credential) {
    const [grant] = await db
      .select({ validUntil: deviceGroupGrants.validUntil, revokedAt: deviceGroupGrants.revokedAt })
      .from(deviceGroupGrants)
      .where(and(eq(deviceGroupGrants.deviceId, device.id), eq(deviceGroupGrants.groupId, groupId), eq(deviceGroupGrants.credentialId, credential.id)))
      .orderBy(desc(deviceGroupGrants.validUntil))
      .limit(1);
    if (grant && !grant.revokedAt && grant.validUntil > now) hasActiveGrant = true;
    else if (grant && (grant.revokedAt || grant.validUntil <= now)) hasExpiredGrantForCurrent = true;
  }

  const roomReady = Boolean(membership.matrixRoomId);
  const dailyCodeReady = Boolean(credential);
  const accessStatus = deriveGroupGateStatus({
    deviceStatus,
    identityReady,
    roomReady,
    dailyCodeReady,
    hasActiveGrant,
    hasExpiredGrantForCurrent,
  });

  return NextResponse.json(
    {
      role: membership.role,
      deviceStatus,
      identityReady,
      roomReady,
      dailyCodeReady,
      localDate: credential?.localDate ?? null,
      validUntil: credential?.validUntil.toISOString() ?? null,
      accessStatus,
    },
    { headers: { "cache-control": "no-store" } },
  );
}
