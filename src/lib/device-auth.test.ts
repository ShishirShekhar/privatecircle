import { describe, expect, it } from "vitest";
import { canVerifyTargetDevice, deriveDeviceStatus, deriveGroupGateStatus, hashDeviceCookie } from "./device-auth";

const now = new Date();
const makeDevice = (overrides?: Partial<{ id: string; userId: string; verifiedAt: Date | null; revokedAt: Date | null }>) => ({
  id: overrides?.id ?? "dev-1",
  userId: overrides?.userId ?? "user-1",
  verifiedAt: overrides?.verifiedAt === undefined ? null : overrides.verifiedAt,
  revokedAt: overrides?.revokedAt === undefined ? null : overrides.revokedAt,
});

describe("device authorization policy", () => {
  it("hashes device cookies deterministically without returning the raw secret", () => {
    const hash = hashDeviceCookie("secret-device-cookie");
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hash).not.toContain("secret-device-cookie");
    expect(hashDeviceCookie("secret-device-cookie")).toBe(hash);
  });

  it("derives device statuses accurately with revocation taking precedence", () => {
    expect(deriveDeviceStatus({ verifiedAt: null, revokedAt: null })).toBe("pending_verification");
    expect(deriveDeviceStatus({ verifiedAt: now, revokedAt: null })).toBe("verified");
    expect(deriveDeviceStatus({ verifiedAt: now, revokedAt: now })).toBe("revoked");
  });

  it("allows first-device onboarding only when the user has zero verified devices and self-requests", () => {
    const first = makeDevice({ id: "dev-1" });
    expect(canVerifyTargetDevice({ actorUserId: "user-1", target: first, requester: first, verifiedDeviceCount: 0 })).toEqual({
      allowed: true,
      method: "initial_onboarding",
    });

    const other = makeDevice({ id: "dev-2" });
    expect(canVerifyTargetDevice({ actorUserId: "user-1", target: first, requester: other, verifiedDeviceCount: 0 })).toEqual({
      allowed: false,
      reason: "cannot_self_approve",
    });
  });

  it("blocks pending devices from self-approving once another verified device exists", () => {
    const pending = makeDevice({ id: "dev-2", verifiedAt: null });
    expect(canVerifyTargetDevice({ actorUserId: "user-1", target: pending, requester: pending, verifiedDeviceCount: 1 })).toEqual({
      allowed: false,
      reason: "requester_not_verified",
    });
  });

  it("allows an existing verified device to approve a new pending device", () => {
    const verified = makeDevice({ id: "dev-1", verifiedAt: now });
    const pending = makeDevice({ id: "dev-2", verifiedAt: null });
    expect(canVerifyTargetDevice({ actorUserId: "user-1", target: pending, requester: verified, verifiedDeviceCount: 1 })).toEqual({
      allowed: true,
      method: "verified_device",
    });
  });

  it("rejects cross-user, revoked, missing, and already-verified targets", () => {
    const verified = makeDevice({ id: "dev-1", verifiedAt: now });
    expect(canVerifyTargetDevice({ actorUserId: "user-1", target: null, requester: verified, verifiedDeviceCount: 1 })).toEqual({
      allowed: false,
      reason: "not_found",
    });
    expect(canVerifyTargetDevice({ actorUserId: "user-1", target: makeDevice({ userId: "user-2" }), requester: verified, verifiedDeviceCount: 1 })).toEqual({
      allowed: false,
      reason: "not_found",
    });
    expect(canVerifyTargetDevice({ actorUserId: "user-1", target: makeDevice({ id: "dev-2", revokedAt: now }), requester: verified, verifiedDeviceCount: 1 })).toEqual({
      allowed: false,
      reason: "revoked",
    });
    expect(canVerifyTargetDevice({ actorUserId: "user-1", target: makeDevice({ id: "dev-2", verifiedAt: now }), requester: verified, verifiedDeviceCount: 1 })).toEqual({
      allowed: false,
      reason: "already_verified",
    });
    expect(canVerifyTargetDevice({ actorUserId: "user-1", target: makeDevice({ id: "dev-2" }), requester: makeDevice({ id: "dev-1", verifiedAt: now, revokedAt: now }), verifiedDeviceCount: 1 })).toEqual({
      allowed: false,
      reason: "requester_required",
    });
  });

  it("derives group daily-access gate status honestly", () => {
    const ready = { deviceStatus: "verified" as const, identityReady: true, roomReady: true, dailyCodeReady: true, hasActiveGrant: false, hasExpiredGrantForCurrent: false };
    expect(deriveGroupGateStatus({ ...ready, deviceStatus: "pending_verification" })).toBe("blocked");
    expect(deriveGroupGateStatus({ ...ready, identityReady: false })).toBe("blocked");
    expect(deriveGroupGateStatus({ ...ready, roomReady: false })).toBe("blocked");
    expect(deriveGroupGateStatus({ ...ready, dailyCodeReady: false })).toBe("blocked");
    expect(deriveGroupGateStatus(ready)).toBe("required");
    expect(deriveGroupGateStatus({ ...ready, hasExpiredGrantForCurrent: true })).toBe("expired");
    expect(deriveGroupGateStatus({ ...ready, hasActiveGrant: true })).toBe("valid");
  });
});
