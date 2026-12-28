import { createHash } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import type { getDb } from "@/lib/db";
import { devices } from "@/lib/db/schema";

export const DEVICE_COOKIE_NAME = "pc_device";

export type DeviceSummary = {
  id: string;
  userId: string;
  platformDeviceId: string;
  label: string;
  verifiedAt: Date | null;
  verificationMethod: string | null;
  lastSeenAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
};

export type DeviceStatus = "verified" | "pending_verification" | "revoked";

export function hashDeviceCookie(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

export function deriveDeviceStatus(device: { verifiedAt: Date | null; revokedAt: Date | null }): DeviceStatus {
  if (device.revokedAt) return "revoked";
  return device.verifiedAt ? "verified" : "pending_verification";
}

export type VerifyAuthorizationDecision =
  | { allowed: true; method: "initial_onboarding" | "verified_device" }
  | { allowed: false; reason: "not_found" | "revoked" | "already_verified" | "requester_required" | "requester_not_verified" | "cannot_self_approve" };

/**
 * Pure authorization rule for verifying a browser device.
 * - First device bootstrap: allowed ONLY when the user has 0 verified non-revoked devices
 *   AND the requester IS the target device.
 * - Additional devices: allowed ONLY when the requester is a DIFFERENT verified non-revoked
 *   device belonging to the same user.
 */
export function canVerifyTargetDevice(input: {
  actorUserId: string;
  target: Pick<DeviceSummary, "id" | "userId" | "verifiedAt" | "revokedAt"> | null;
  requester: Pick<DeviceSummary, "id" | "userId" | "verifiedAt" | "revokedAt"> | null;
  verifiedDeviceCount: number;
}): VerifyAuthorizationDecision {
  const { actorUserId, target, requester, verifiedDeviceCount } = input;
  if (!target || target.userId !== actorUserId) return { allowed: false, reason: "not_found" };
  if (target.revokedAt) return { allowed: false, reason: "revoked" };
  if (target.verifiedAt) return { allowed: false, reason: "already_verified" };
  if (!requester || requester.userId !== actorUserId || requester.revokedAt) {
    return { allowed: false, reason: "requester_required" };
  }
  if (verifiedDeviceCount === 0) {
    if (requester.id !== target.id) return { allowed: false, reason: "cannot_self_approve" };
    return { allowed: true, method: "initial_onboarding" };
  }
  if (!requester.verifiedAt) return { allowed: false, reason: "requester_not_verified" };
  if (requester.id === target.id) return { allowed: false, reason: "cannot_self_approve" };
  return { allowed: true, method: "verified_device" };
}

export type GateStatus = "blocked" | "required" | "valid" | "expired";

export function deriveGroupGateStatus(input: {
  deviceStatus: DeviceStatus | "unregistered";
  identityReady: boolean;
  roomReady: boolean;
  dailyCodeReady: boolean;
  hasActiveGrant: boolean;
  hasExpiredGrantForCurrent: boolean;
}): GateStatus {
  if (input.deviceStatus !== "verified" || !input.identityReady || !input.roomReady || !input.dailyCodeReady) {
    return "blocked";
  }
  if (input.hasActiveGrant) return "valid";
  if (input.hasExpiredGrantForCurrent) return "expired";
  return "required";
}

export async function getCurrentDevice(
  db: ReturnType<typeof getDb>,
  userId: string,
  cookieValue: string | undefined,
): Promise<DeviceSummary | null> {
  if (!cookieValue) return null;
  const cookieHash = hashDeviceCookie(cookieValue);
  const [device] = await db
    .select({
      id: devices.id,
      userId: devices.userId,
      platformDeviceId: devices.platformDeviceId,
      label: devices.label,
      verifiedAt: devices.verifiedAt,
      verificationMethod: devices.verificationMethod,
      lastSeenAt: devices.lastSeenAt,
      revokedAt: devices.revokedAt,
      createdAt: devices.createdAt,
    })
    .from(devices)
    .where(and(eq(devices.cookieHash, cookieHash), eq(devices.userId, userId), isNull(devices.revokedAt)))
    .limit(1);
  return device ?? null;
}

export function extractRequestId(headers: Headers): string {
  return headers.get("x-request-id")?.slice(0, 80) || crypto.randomUUID();
}
