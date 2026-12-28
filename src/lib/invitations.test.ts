import { describe, expect, it } from "vitest";
import {
  canAcceptInvitation,
  canManageMembers,
  canRemoveMember,
  computeEmailBackoffMs,
  generateInvitationToken,
  hashInvitationToken,
  normalizeEmail,
} from "./invitations";

describe("invitations, member permissions, and email retry backoff", () => {
  const now = new Date("2026-12-29T00:00:00Z");

  it("generates opaque invitation tokens and stores only SHA-256 hashes", () => {
    const raw = generateInvitationToken();
    const hash = hashInvitationToken(raw);
    expect(raw.length).toBeGreaterThanOrEqual(40);
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hash).not.toContain(raw);
    expect(hashInvitationToken(`  ${raw}  `)).toBe(hash);
  });

  it("normalizes email addresses and enforces verified matching acceptance", () => {
    expect(normalizeEmail("  Alice@Example.COM ")).toBe("alice@example.com");
    const valid = {
      emailNormalized: "alice@example.com",
      expiresAt: new Date(now.getTime() + 60_000),
      acceptedAt: null,
      revokedAt: null,
    };

    expect(canAcceptInvitation({ invitation: valid, userEmailNormalized: "Alice@example.com", emailVerified: true, now })).toEqual({ allowed: true });
    expect(canAcceptInvitation({ invitation: null, userEmailNormalized: "alice@example.com", emailVerified: true, now })).toEqual({ allowed: false, reason: "not_found" });
    expect(canAcceptInvitation({ invitation: { ...valid, revokedAt: now }, userEmailNormalized: "alice@example.com", emailVerified: true, now })).toEqual({ allowed: false, reason: "revoked" });
    expect(canAcceptInvitation({ invitation: { ...valid, acceptedAt: now }, userEmailNormalized: "alice@example.com", emailVerified: true, now })).toEqual({ allowed: false, reason: "already_accepted" });
    expect(canAcceptInvitation({ invitation: { ...valid, expiresAt: now }, userEmailNormalized: "alice@example.com", emailVerified: true, now })).toEqual({ allowed: false, reason: "expired" });
    expect(canAcceptInvitation({ invitation: valid, userEmailNormalized: "alice@example.com", emailVerified: false, now })).toEqual({ allowed: false, reason: "email_unverified" });
    expect(canAcceptInvitation({ invitation: valid, userEmailNormalized: "mallory@example.com", emailVerified: true, now })).toEqual({ allowed: false, reason: "email_mismatch" });
  });

  it("restricts member management and removal strictly to the owner", () => {
    expect(canManageMembers("owner")).toBe(true);
    expect(canManageMembers("admin")).toBe(false);
    expect(canManageMembers("member")).toBe(false);

    expect(canRemoveMember({ actorRole: "owner", actorUserId: "u1", targetRole: "member", targetUserId: "u2" })).toEqual({ allowed: true });
    expect(canRemoveMember({ actorRole: "owner", actorUserId: "u1", targetRole: "admin", targetUserId: "u2" })).toEqual({ allowed: true });
    expect(canRemoveMember({ actorRole: "admin", actorUserId: "u1", targetRole: "member", targetUserId: "u2" })).toEqual({ allowed: false, reason: "not_owner" });
    expect(canRemoveMember({ actorRole: "owner", actorUserId: "u1", targetRole: "owner", targetUserId: "u1" })).toEqual({ allowed: false, reason: "cannot_remove_self" });
    expect(canRemoveMember({ actorRole: "owner", actorUserId: "u1", targetRole: "owner", targetUserId: "u2" })).toEqual({ allowed: false, reason: "cannot_remove_owner" });
  });

  it("computes bounded exponential backoff for email retries", () => {
    expect(computeEmailBackoffMs(1)).toBe(60_000);
    expect(computeEmailBackoffMs(2)).toBe(120_000);
    expect(computeEmailBackoffMs(3)).toBe(240_000);
    expect(computeEmailBackoffMs(10)).toBeLessThanOrEqual(60 * 60 * 1000);
  });
});
