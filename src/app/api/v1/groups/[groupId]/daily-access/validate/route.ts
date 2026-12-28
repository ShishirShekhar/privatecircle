import { createHash } from "node:crypto";
import { and, eq, gt, isNull, lte } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { verifyDailyCode } from "@/lib/daily-code";
import { createGatewayCredential } from "@/lib/gateway-credential";
import { getDb } from "@/lib/db";
import { env } from "@/lib/env";
import { dailyCredentials, deviceGroupGrants, devices, groupDeviceIdentities, groupMemberIdentities, groupMemberships, groups } from "@/lib/db/schema";
import { hasSameOrigin } from "@/lib/http";
import { consumeLimit, privacyHash } from "@/lib/rate-limit";
import { getSession } from "@/lib/session";

const bodySchema = z.object({ code: z.string().trim().min(15).max(32) });

export async function POST(request: NextRequest, context: { params: Promise<{ groupId: string }> }) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: "Request origin was not accepted." }, { status: 403 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const deviceSecret = request.cookies.get("pc_device")?.value;
  if (!deviceSecret) return NextResponse.json({ error: "Register and verify this device first." }, { status: 403 });
  const input = bodySchema.safeParse(await request.json().catch(() => null));
  if (!input.success) return NextResponse.json({ error: "Enter the current group code." }, { status: 400 });
  const { groupId } = await context.params;
  const db = getDb();
  const [device] = await db.select({ id: devices.id, verifiedAt: devices.verifiedAt }).from(devices).where(and(eq(devices.cookieHash, createHash("sha256").update(deviceSecret).digest("hex")), eq(devices.userId, session.userId), isNull(devices.revokedAt))).limit(1);
  if (!device?.verifiedAt) return NextResponse.json({ error: "This device must be verified before it can access a group." }, { status: 403 });
  const [membership] = await db.select({ groupId: groups.id, status: groups.status, matrixRoomId: groups.matrixRoomId, membershipStatus: groupMemberships.status }).from(groupMemberships).innerJoin(groups, eq(groups.id, groupMemberships.groupId)).where(and(eq(groups.id, groupId), eq(groups.status, "active"), eq(groupMemberships.status, "active"), eq(groupMemberships.userId, session.userId))).limit(1);
  if (!membership || membership.status !== "active" || membership.membershipStatus !== "active") return NextResponse.json({ error: "This account is not an active group member." }, { status: 403 });
  if (!membership.matrixRoomId) return NextResponse.json({ error: "This group's encrypted room is not ready yet." }, { status: 503 });
  const [identity] = await db.select({ id: groupDeviceIdentities.id, matrixUserId: groupMemberIdentities.matrixUserId, matrixDeviceId: groupDeviceIdentities.matrixDeviceId, encryptedAccessToken: groupDeviceIdentities.encryptedAccessToken }).from(groupDeviceIdentities).innerJoin(groupMemberIdentities, eq(groupMemberIdentities.id, groupDeviceIdentities.identityId)).where(and(eq(groupMemberIdentities.groupId, groupId), eq(groupMemberIdentities.userId, session.userId), eq(groupMemberIdentities.status, "provisioned"), isNull(groupMemberIdentities.revokedAt), eq(groupDeviceIdentities.deviceId, device.id), eq(groupDeviceIdentities.status, "provisioned"), isNull(groupDeviceIdentities.revokedAt))).limit(1);
  if (!identity?.encryptedAccessToken) return NextResponse.json({ error: "This device's secure group identity is not ready yet." }, { status: 503 });
  const now = new Date();
  const [credential] = await db.select().from(dailyCredentials).where(and(eq(dailyCredentials.groupId, groupId), lte(dailyCredentials.validFrom, now), gt(dailyCredentials.validUntil, now))).limit(1);
  if (!credential) return NextResponse.json({ error: "Today's group code is not ready yet." }, { status: 503 });
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const attempts = await Promise.all([
    consumeLimit(`code:user:${session.userId}:${groupId}`, 12, 15 * 60 * 1000),
    consumeLimit(`code:device:${device.id}:${groupId}`, 12, 15 * 60 * 1000),
    consumeLimit(`code:ip:${privacyHash(ip)}:${groupId}`, 40, 15 * 60 * 1000),
  ]);
  if (attempts.some((allowed) => !allowed)) return NextResponse.json({ error: "Too many attempts. Try again later." }, { status: 429, headers: { "retry-after": "900" } });
  if (!(await verifyDailyCode(credential.verifier, input.data.code))) return NextResponse.json({ error: "The code is invalid or expired." }, { status: 401 });
  await db.insert(deviceGroupGrants).values({ deviceId: device.id, groupId, credentialId: credential.id, validFrom: credential.validFrom, validUntil: credential.validUntil }).onConflictDoUpdate({ target: [deviceGroupGrants.deviceId, deviceGroupGrants.groupId, deviceGroupGrants.credentialId], set: { validFrom: credential.validFrom, validUntil: credential.validUntil, revokedAt: null } });
  if (!env.GATEWAY_SIGNING_SECRET || !env.MATRIX_TOKEN_ENCRYPTION_KEY) return NextResponse.json({ error: "Secure group access is not configured yet." }, { status: 503 });
  const gatewayCredential = await createGatewayCredential({ userId: session.userId, deviceId: device.id, groupId, identityId: identity.id, matrixUserId: identity.matrixUserId, matrixDeviceId: identity.matrixDeviceId, credentialId: credential.id }, env.GATEWAY_SIGNING_SECRET, credential.validUntil);
  return NextResponse.json({ status: "valid", validUntil: credential.validUntil.toISOString(), deviceId: device.id, matrixRoomId: membership.matrixRoomId, matrixIdentity: { userId: identity.matrixUserId, deviceId: identity.matrixDeviceId }, gatewayCredential }, { headers: { "cache-control": "no-store" } });
}
