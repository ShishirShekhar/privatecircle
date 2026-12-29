export function validateDisplayName(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.length < 2 || trimmed.length > 60) return null;
  return trimmed;
}

export function canDeleteAccount(input: {
  ownedBlockingGroupCount: number;
  confirmEmail: string;
  accountEmail: string;
}):
  | { allowed: true }
  | { allowed: false; reason: "owns_active_groups" | "email_mismatch" } {
  if (input.ownedBlockingGroupCount > 0) {
    return { allowed: false, reason: "owns_active_groups" };
  }
  if (input.confirmEmail.trim().toLowerCase() !== input.accountEmail.trim().toLowerCase()) {
    return { allowed: false, reason: "email_mismatch" };
  }
  return { allowed: true };
}

const ACTION_LABELS: Record<string, string> = {
  "device.verified": "A browser device was verified.",
  "device.revoked": "A browser device was revoked.",
  "member.invited": "A member invitation was created.",
  "member.invitation_accepted": "A member joined the group.",
  "member.invitation_revoked": "A pending invitation was revoked.",
  "member.updated": "A member's role or history permission was updated.",
  "member.removed": "A member was removed from the group.",
  "group.settings_updated": "Group settings were updated.",
  "group.ownership_transferred": "Group ownership was transferred.",
  "group.deletion_started": "Group access was locked and deletion started.",
  "group.inactivity_deletion_started": "Group was locked for 45 days of inactivity.",
  "group.restored": "Group was restored from pending deletion.",
  "group.permanently_deleted": "Group was permanently deleted.",
  "account.profile_updated": "Your profile display name was updated.",
  "account.deleted": "Account deletion completed.",
};

/** Formats security audit events into content-free notification summaries (never leaks codes or chat). */
export function formatNotificationSummary(action: string, groupName?: string | null): string {
  const base = ACTION_LABELS[action] ?? "Account or group activity recorded.";
  return groupName ? `${groupName}: ${base}` : base;
}
