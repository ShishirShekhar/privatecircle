import { describe, expect, it } from "vitest";
import {
  INACTIVITY_LOCK_MS,
  INACTIVITY_WARNING_MS,
  activityReferenceTime,
  daysRemainingUntil,
  evaluateInactivityAction,
} from "./inactivity-lifecycle";

const DAY_MS = 24 * 60 * 60 * 1000;

describe("inactivity lifecycle rules", () => {
  const createdAt = new Date("2026-01-01T00:00:00Z");

  it("uses createdAt when no message has been sent and lastMessageAt otherwise", () => {
    const lastMessageAt = new Date("2026-01-10T00:00:00Z");
    expect(activityReferenceTime({ createdAt, lastMessageAt: null })).toEqual(createdAt);
    expect(activityReferenceTime({ createdAt, lastMessageAt })).toEqual(lastMessageAt);
  });

  it("does nothing before day 30", () => {
    const now = new Date(createdAt.getTime() + 29 * DAY_MS);
    expect(
      evaluateInactivityAction({ status: "active", createdAt, lastMessageAt: null, warningSentAt: null, restoreUntil: null }, now),
    ).toEqual({ kind: "none" });
  });

  it("sends exactly one warning starting at day 30", () => {
    const now = new Date(createdAt.getTime() + INACTIVITY_WARNING_MS);
    expect(
      evaluateInactivityAction({ status: "active", createdAt, lastMessageAt: null, warningSentAt: null, restoreUntil: null }, now),
    ).toEqual({ kind: "send_warning", scheduledDeletionAt: new Date(createdAt.getTime() + INACTIVITY_LOCK_MS) });

    expect(
      evaluateInactivityAction({ status: "active", createdAt, lastMessageAt: null, warningSentAt: now, restoreUntil: null }, now),
    ).toEqual({ kind: "none" });
  });

  it("resets cleanly when a user message arrives after a warning but before day 45", () => {
    const warningSentAt = new Date(createdAt.getTime() + 31 * DAY_MS);
    const messageAt = new Date(createdAt.getTime() + 40 * DAY_MS);
    const checkAt = new Date(createdAt.getTime() + 50 * DAY_MS);
    expect(
      evaluateInactivityAction({ status: "active", createdAt, lastMessageAt: messageAt, warningSentAt: null, restoreUntil: null }, checkAt),
    ).toEqual({ kind: "none" });
    expect(daysRemainingUntil(new Date(warningSentAt.getTime() + 14 * DAY_MS), new Date(warningSentAt.getTime() + 2 * DAY_MS))).toBe(12);
  });

  it("locks group at day 45 even if a warning was missed", () => {
    const now = new Date(createdAt.getTime() + INACTIVITY_LOCK_MS);
    expect(
      evaluateInactivityAction({ status: "active", createdAt, lastMessageAt: null, warningSentAt: null, restoreUntil: null }, now),
    ).toEqual({ kind: "start_deletion", restoreUntil: new Date(now.getTime() + 14 * DAY_MS) });
  });

  it("waits during the 14-day restore window and permanently deletes at day 59", () => {
    const lockAt = new Date(createdAt.getTime() + INACTIVITY_LOCK_MS);
    const restoreUntil = new Date(lockAt.getTime() + 14 * DAY_MS);
    expect(
      evaluateInactivityAction(
        { status: "deletion_pending", createdAt, lastMessageAt: null, warningSentAt: null, restoreUntil },
        new Date(restoreUntil.getTime() - 1000),
      ),
    ).toEqual({ kind: "none" });
    expect(
      evaluateInactivityAction(
        { status: "deletion_pending", createdAt, lastMessageAt: null, warningSentAt: null, restoreUntil },
        restoreUntil,
      ),
    ).toEqual({ kind: "permanently_delete" });
    expect(
      evaluateInactivityAction(
        { status: "deleted", createdAt, lastMessageAt: null, warningSentAt: null, restoreUntil },
        restoreUntil,
      ),
    ).toEqual({ kind: "none" });
  });
});
