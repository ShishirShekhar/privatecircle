export const MAX_GROUP_MEMBERS = 100;
export const RESTORE_WINDOW_DAYS = 14;
export const RESTORE_WINDOW_MS = RESTORE_WINDOW_DAYS * 24 * 60 * 60 * 1000;

export type GroupRole = "owner" | "admin" | "member";
export type HistoryAccessMode = "from_join" | "all_history";
export type GroupLifecycleStatus = "active" | "deletion_pending" | "deleted";

export function isValidIanaTimezone(value: string): boolean {
  if (!value || value.length > 80) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export function canAddGroupMember(activeMemberCount: number): boolean {
  return Number.isInteger(activeMemberCount) && activeMemberCount >= 0 && activeMemberCount < MAX_GROUP_MEMBERS;
}

export function canUpdateGroupSettings(input: {
  actorRole: string;
  groupStatus: GroupLifecycleStatus;
}): { allowed: true } | { allowed: false; reason: "not_owner" | "group_unavailable" } {
  if (input.actorRole !== "owner") return { allowed: false, reason: "not_owner" };
  if (input.groupStatus !== "active") return { allowed: false, reason: "group_unavailable" };
  return { allowed: true };
}

export function canUpdateMember(input: {
  actorRole: string;
  actorUserId: string;
  targetRole: GroupRole;
  targetUserId: string;
  nextRole?: "admin" | "member";
  nextHistoryAccess?: HistoryAccessMode;
}): { allowed: true } | { allowed: false; reason: "not_owner" | "no_changes" | "cannot_change_owner_role" } {
  if (input.actorRole !== "owner") return { allowed: false, reason: "not_owner" };
  if (input.nextRole === undefined && input.nextHistoryAccess === undefined) {
    return { allowed: false, reason: "no_changes" };
  }
  if (input.nextRole !== undefined && (input.targetRole === "owner" || input.targetUserId === input.actorUserId)) {
    return { allowed: false, reason: "cannot_change_owner_role" };
  }
  return { allowed: true };
}

export function canInitiateGroupDelete(input: {
  actorRole: string;
  groupStatus: GroupLifecycleStatus;
  groupName: string;
  confirmName: string;
}): { allowed: true } | { allowed: false; reason: "not_owner" | "group_unavailable" | "confirmation_mismatch" } {
  if (input.actorRole !== "owner") return { allowed: false, reason: "not_owner" };
  if (input.groupStatus !== "active") return { allowed: false, reason: "group_unavailable" };
  if (input.confirmName.trim() !== input.groupName.trim()) {
    return { allowed: false, reason: "confirmation_mismatch" };
  }
  return { allowed: true };
}

export function canRestoreGroup(input: {
  actorRole: string;
  groupStatus: GroupLifecycleStatus;
  restoreUntil: Date | null;
  now: Date;
}): { allowed: true } | { allowed: false; reason: "not_owner" | "not_pending_deletion" | "restore_window_expired" } {
  if (input.actorRole !== "owner") return { allowed: false, reason: "not_owner" };
  if (input.groupStatus !== "deletion_pending") return { allowed: false, reason: "not_pending_deletion" };
  if (!input.restoreUntil || input.restoreUntil.getTime() <= input.now.getTime()) {
    return { allowed: false, reason: "restore_window_expired" };
  }
  return { allowed: true };
}

export function canRevokeInvitation(input: {
  actorRole: string;
  acceptedAt: Date | null;
  revokedAt: Date | null;
}): { allowed: true } | { allowed: false; reason: "not_owner" | "already_accepted" | "already_revoked" } {
  if (input.actorRole !== "owner") return { allowed: false, reason: "not_owner" };
  if (input.acceptedAt) return { allowed: false, reason: "already_accepted" };
  if (input.revokedAt) return { allowed: false, reason: "already_revoked" };
  return { allowed: true };
}

export function canTransferOwnership(input: {
  actorRole: string;
  actorUserId: string;
  groupStatus: GroupLifecycleStatus;
  groupName: string;
  confirmName: string;
  targetUserId: string;
  targetStatus: string | null;
}):
  | { allowed: true }
  | { allowed: false; reason: "not_owner" | "group_unavailable" | "confirmation_mismatch" | "invalid_target" } {
  if (input.actorRole !== "owner") return { allowed: false, reason: "not_owner" };
  if (input.groupStatus !== "active") return { allowed: false, reason: "group_unavailable" };
  if (input.confirmName.trim() !== input.groupName.trim()) {
    return { allowed: false, reason: "confirmation_mismatch" };
  }
  if (!input.targetUserId || input.targetUserId === input.actorUserId || input.targetStatus !== "active") {
    return { allowed: false, reason: "invalid_target" };
  }
  return { allowed: true };
}
