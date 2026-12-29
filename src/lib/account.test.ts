import { describe, expect, it } from "vitest";
import { canDeleteAccount, formatNotificationSummary, validateDisplayName } from "./account";

describe("account management rules", () => {
  it("validates display names", () => {
    expect(validateDisplayName("  Alice  ")).toBe("Alice");
    expect(validateDisplayName("A")).toBeNull();
    expect(validateDisplayName("x".repeat(61))).toBeNull();
  });

  it("blocks account deletion when user owns active/pending groups or email mismatches", () => {
    expect(canDeleteAccount({ ownedBlockingGroupCount: 0, confirmEmail: "Alice@Example.com", accountEmail: "alice@example.com" })).toEqual({ allowed: true });
    expect(canDeleteAccount({ ownedBlockingGroupCount: 1, confirmEmail: "alice@example.com", accountEmail: "alice@example.com" })).toEqual({ allowed: false, reason: "owns_active_groups" });
    expect(canDeleteAccount({ ownedBlockingGroupCount: 0, confirmEmail: "other@example.com", accountEmail: "alice@example.com" })).toEqual({ allowed: false, reason: "email_mismatch" });
  });

  it("formats content-free notification summaries safely", () => {
    expect(formatNotificationSummary("device.verified")).toBe("A browser device was verified.");
    expect(formatNotificationSummary("member.removed", "Team")).toBe("Team: A member was removed from the group.");
    expect(formatNotificationSummary("unknown.event", "Team")).toBe("Team: Account or group activity recorded.");
  });
});
