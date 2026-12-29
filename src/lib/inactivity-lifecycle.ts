import { RESTORE_WINDOW_MS } from "@/lib/group-management";

export const INACTIVITY_WARNING_DAYS = 30;
export const INACTIVITY_LOCK_DAYS = 45;
const DAY_MS = 24 * 60 * 60 * 1000;
export const INACTIVITY_WARNING_MS = INACTIVITY_WARNING_DAYS * DAY_MS;
export const INACTIVITY_LOCK_MS = INACTIVITY_LOCK_DAYS * DAY_MS;

export type InactivityGroupSnapshot = {
  status: "active" | "deletion_pending" | "deleted";
  createdAt: Date;
  lastMessageAt: Date | null;
  warningSentAt: Date | null;
  restoreUntil: Date | null;
};

export type InactivityAction =
  | { kind: "none" }
  | { kind: "send_warning"; scheduledDeletionAt: Date }
  | { kind: "start_deletion"; restoreUntil: Date }
  | { kind: "permanently_delete" };

export function activityReferenceTime(group: Pick<InactivityGroupSnapshot, "createdAt" | "lastMessageAt">): Date {
  return group.lastMessageAt ?? group.createdAt;
}

export function evaluateInactivityAction(group: InactivityGroupSnapshot, now: Date): InactivityAction {
  if (group.status === "deleted") return { kind: "none" };

  if (group.status === "deletion_pending") {
    if (group.restoreUntil && now.getTime() >= group.restoreUntil.getTime()) {
      return { kind: "permanently_delete" };
    }
    return { kind: "none" };
  }

  const refMs = activityReferenceTime(group).getTime();
  const elapsedMs = now.getTime() - refMs;

  if (elapsedMs >= INACTIVITY_LOCK_MS) {
    return { kind: "start_deletion", restoreUntil: new Date(now.getTime() + RESTORE_WINDOW_MS) };
  }

  if (elapsedMs >= INACTIVITY_WARNING_MS && !group.warningSentAt) {
    return { kind: "send_warning", scheduledDeletionAt: new Date(refMs + INACTIVITY_LOCK_MS) };
  }

  return { kind: "none" };
}

export function daysRemainingUntil(target: Date | null, now: Date): number | null {
  if (!target) return null;
  return Math.max(0, Math.ceil((target.getTime() - now.getTime()) / DAY_MS));
}
