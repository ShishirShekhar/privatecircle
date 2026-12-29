import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({ env: { APP_ORIGIN: "http://localhost:3000" } }));

describe("CSRF same-origin validation", () => {
  it("accepts only exact APP_ORIGIN matches", async () => {
    const { hasSameOrigin } = await import("./http");
    expect(hasSameOrigin(new NextRequest("http://localhost:3000/api/v1/groups", { headers: { origin: "http://localhost:3000" } }))).toBe(true);
    expect(hasSameOrigin(new NextRequest("http://localhost:3000/api/v1/groups"))).toBe(false);
    expect(hasSameOrigin(new NextRequest("http://localhost:3000/api/v1/groups", { headers: { origin: "https://evil.example" } }))).toBe(false);
    expect(hasSameOrigin(new NextRequest("http://localhost:3000/api/v1/groups", { headers: { origin: "http://localhost:3000.evil.example" } }))).toBe(false);
    expect(hasSameOrigin(new NextRequest("http://localhost:3000/api/v1/groups", { headers: { origin: "http://localhost:3000/" } }))).toBe(false);
  });
});
