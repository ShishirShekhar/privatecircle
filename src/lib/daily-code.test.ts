import { describe, expect, it } from "vitest";
import { dailyWindow, generateDailyCode, hashDailyCode, verifyDailyCode } from "@/lib/daily-code";

describe("daily group code utilities", () => {
  it("generates a grouped 16-symbol Base32 code", () => {
    const code = generateDailyCode();
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{4}(?:-[A-HJ-NP-Z2-9]{4}){3}$/);
  });

  it("uses the group's calendar date and midnight boundary", () => {
    const window = dailyWindow(new Date("2026-12-28T18:30:00.000Z"), "Asia/Kolkata");
    expect(window.localDate).toBe("2026-12-29");
    expect(window.validFrom.toISOString()).toBe("2026-12-28T18:30:00.000Z");
    expect(window.validUntil.toISOString()).toBe("2026-12-29T18:30:00.000Z");
  });

  it("uses IANA timezone transitions instead of assuming every day is 24 hours", () => {
    const window = dailyWindow(new Date("2026-03-08T12:00:00.000Z"), "America/New_York");
    expect(window.localDate).toBe("2026-03-08");
    expect(window.validUntil.getTime() - window.validFrom.getTime()).toBe(23 * 60 * 60 * 1000);
  });

  it("verifies a normalized code using Argon2id", async () => {
    const verifier = await hashDailyCode("ABCD-EFGH-JKLM-NPQR");
    expect(await verifyDailyCode(verifier, "abcd efgh jklm npqr".replaceAll(" ", "-"))).toBe(true);
    expect(await verifyDailyCode(verifier, "ABCD-EFGH-JKLM-NPQS")).toBe(false);
  }, 15_000);
});
