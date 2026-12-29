import { describe, expect, it } from "vitest";
import {
  MAX_GROUP_MEMBERS,
  RESTORE_WINDOW_MS,
  canAddGroupMember,
  canInitiateGroupDelete,
  canRestoreGroup,
  canRevokeInvitation,
  canTransferOwnership,
  canUpdateGroupSettings,
  canUpdateMember,
  isValidIanaTimezone,
} from "./group-management";

describe("group management rules", () => {
  const now = new Date("2026-12-29T05:00:00Z");

  it("validates IANA timezones strictly", () => {
    expect(isValidIanaTimezone("Asia/Kolkata")).toBe(true);
    expect(isValidIanaTimezone("America/New_York")).toBe(true);
    expect(isValidIanaTimezone("UTC")).toBe(true);
    expect(isValidIanaTimezone("Mars/Olympus_Mons")).toBe(false);
    expect(isValidIanaTimezone("")).toBe(false);
  });

  it("enforces the 100-member cap", () => {
    expect(MAX_GROUP_MEMBERS).toBe(100);
    expect(canAddGroupMember(0)).toBe(true);
    expect(canAddGroupMember(99)).toBe(true);
    expect(canAddGroupMember(100)).toBe(false);
    expect(canAddGroupMember(105)).toBe(false);
    expect(canAddGroupMember(-1)).toBe(false);
  });

  it("restricts group settings updates to owner of an active group", () => {
    expect(canUpdateGroupSettings({ actorRole: "owner", groupStatus: "active" })).toEqual({ allowed: true });
    expect(canUpdateGroupSettings({ actorRole: "admin", groupStatus: "active" })).toEqual({ allowed: false, reason: "not_owner" });
    expect(canUpdateGroupSettings({ actorRole: "member", groupStatus: "active" })).toEqual({ allowed: false, reason: "not_owner" });
    expect(canUpdateGroupSettings({ actorRole: "owner", groupStatus: "deletion_pending" })).toEqual({ allowed: false, reason: "group_unavailable" });
    expect(canUpdateGroupSettings({ actorRole: "owner", groupStatus: "deleted" })).toEqual({ allowed: false, reason: "group_unavailable" });
  });

  it("protects owner role while allowing admin/member promotion and history changes", () => {
    expect(canUpdateMember({ actorRole: "owner", actorUserId: "u1", targetRole: "member", targetUserId: "u2", nextRole: "admin" })).toEqual({ allowed: true });
    expect(canUpdateMember({ actorRole: "owner", actorUserId: "u1", targetRole: "admin", targetUserId: "u2", nextRole: "member" })).toEqual({ allowed: true });
    expect(canUpdateMember({ actorRole: "owner", actorUserId: "u1", targetRole: "member", targetUserId: "u2", nextHistoryAccess: "all_history" })).toEqual({ allowed: true });
    expect(canUpdateMember({ actorRole: "admin", actorUserId: "u1", targetRole: "member", targetUserId: "u2", nextRole: "admin" })).toEqual({ allowed: false, reason: "not_owner" });
    expect(canUpdateMember({ actorRole: "owner", actorUserId: "u1", targetRole: "owner", targetUserId: "u1", nextRole: "member" })).toEqual({ allowed: false, reason: "cannot_change_owner_role" });
    expect(canUpdateMember({ actorRole: "owner", actorUserId: "u1", targetRole: "member", targetUserId: "u2" })).toEqual({ allowed: false, reason: "no_changes" });
  });

  it("requires exact group name confirmation for owner-initiated deletion", () => {
    expect(canInitiateGroupDelete({ actorRole: "owner", groupStatus: "active", groupName: "Core Team", confirmName: "Core Team" })).toEqual({ allowed: true });
    expect(canInitiateGroupDelete({ actorRole: "owner", groupStatus: "active", groupName: "Core Team", confirmName: " Core Team " })).toEqual({ allowed: true });
    expect(canInitiateGroupDelete({ actorRole: "owner", groupStatus: "active", groupName: "Core Team", confirmName: "core team" })).toEqual({ allowed: false, reason: "confirmation_mismatch" });
    expect(canInitiateGroupDelete({ actorRole: "admin", groupStatus: "active", groupName: "Core Team", confirmName: "Core Team" })).toEqual({ allowed: false, reason: "not_owner" });
    expect(canInitiateGroupDelete({ actorRole: "owner", groupStatus: "deletion_pending", groupName: "Core Team", confirmName: "Core Team" })).toEqual({ allowed: false, reason: "group_unavailable" });
  });

  it("allows restore only for owner during the 14-day window", () => {
    const validUntil = new Date(now.getTime() + RESTORE_WINDOW_MS);
    expect(canRestoreGroup({ actorRole: "owner", groupStatus: "deletion_pending", restoreUntil: validUntil, now })).toEqual({ allowed: true });
    expect(canRestoreGroup({ actorRole: "admin", groupStatus: "deletion_pending", restoreUntil: validUntil, now })).toEqual({ allowed: false, reason: "not_owner" });
    expect(canRestoreGroup({ actorRole: "owner", groupStatus: "active", restoreUntil: validUntil, now })).toEqual({ allowed: false, reason: "not_pending_deletion" });
    expect(canRestoreGroup({ actorRole: "owner", groupStatus: "deletion_pending", restoreUntil: now, now })).toEqual({ allowed: false, reason: "restore_window_expired" });
    expect(canRestoreGroup({ actorRole: "owner", groupStatus: "deletion_pending", restoreUntil: null, now })).toEqual({ allowed: false, reason: "restore_window_expired" });
  });

  it("enforces owner-only revocation on pending invitations", () => {
    expect(canRevokeInvitation({ actorRole: "owner", acceptedAt: null, revokedAt: null })).toEqual({ allowed: true });
    expect(canRevokeInvitation({ actorRole: "admin", acceptedAt: null, revokedAt: null })).toEqual({ allowed: false, reason: "not_owner" });
    expect(canRevokeInvitation({ actorRole: "owner", acceptedAt: now, revokedAt: null })).toEqual({ allowed: false, reason: "already_accepted" });
    expect(canRevokeInvitation({ actorRole: "owner", acceptedAt: null, revokedAt: now })).toEqual({ allowed: false, reason: "already_revoked" });
  });

  it("validates ownership transfer strictly", () => {
    const base = {
      actorRole: "owner",
      actorUserId: "u1",
      groupStatus: "active" as const,
      groupName: "Core Team",
      confirmName: "Core Team",
      targetUserId: "u2",
      targetStatus: "active",
    };
    expect(canTransferOwnership(base)).toEqual({ allowed: true });
    expect(canTransferOwnership({ ...base, actorRole: "admin" })).toEqual({ allowed: false, reason: "not_owner" });
    expect(canTransferOwnership({ ...base, groupStatus: "deletion_pending" })).toEqual({ allowed: false, reason: "group_unavailable" });
    expect(canTransferOwnership({ ...base, confirmName: "wrong" })).toEqual({ allowed: false, reason: "confirmation_mismatch" });
    expect(canTransferOwnership({ ...base, targetUserId: "u1" })).toEqual({ allowed: false, reason: "invalid_target" });
    expect(canTransferOwnership({ ...base, targetStatus: "removed" })).toEqual({ allowed: false, reason: "invalid_target" });
  });
});
