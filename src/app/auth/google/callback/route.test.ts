import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockEnv = {
  GOOGLE_CLIENT_ID: "test-client-id" as string | undefined,
  GOOGLE_CLIENT_SECRET: "test-client-secret" as string | undefined,
  GOOGLE_REDIRECT_URI: "http://localhost:3000/auth/google/callback",
  APP_SESSION_SECRET: "a".repeat(64) as string | undefined,
  DATABASE_URL: "postgresql://user:pass@localhost:5432/db" as string | undefined,
  APP_ORIGIN: "http://localhost:3000",
};

vi.mock("@/lib/env", () => ({ env: mockEnv }));
vi.mock("@/lib/db", () => ({ getDb: vi.fn() }));
vi.mock("@/lib/session", () => ({ createSession: vi.fn() }));

function makeCallbackRequest(query: string, cookies: Record<string, string> = {}) {
  const req = new NextRequest(`http://localhost:3000/auth/google/callback${query}`);
  for (const [key, value] of Object.entries(cookies)) {
    req.cookies.set(key, value);
  }
  return req;
}

describe("GET /auth/google/callback", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockEnv.GOOGLE_CLIENT_ID = "test-client-id";
    mockEnv.GOOGLE_CLIENT_SECRET = "test-client-secret";
    mockEnv.APP_SESSION_SECRET = "a".repeat(64);
    mockEnv.DATABASE_URL = "postgresql://user:pass@localhost:5432/db";
  });

  it("returns 503 when OAuth or database configuration is missing", async () => {
    mockEnv.GOOGLE_CLIENT_ID = undefined;
    const { GET } = await import("./route");
    const res = await GET(makeCallbackRequest("?code=c&state=s"));
    expect(res.status).toBe(503);
  });

  it("rejects missing code, state mismatch, and missing PKCE/nonce cookies", async () => {
    const { GET } = await import("./route");
    expect((await GET(makeCallbackRequest("?state=s", { pc_oauth_state: "s", pc_oauth_nonce: "n", pc_oauth_verifier: "v" }))).status).toBe(400);
    expect((await GET(makeCallbackRequest("?code=c&state=wrong", { pc_oauth_state: "expected", pc_oauth_nonce: "n", pc_oauth_verifier: "v" }))).status).toBe(400);
    expect((await GET(makeCallbackRequest("?code=c&state=s", { pc_oauth_state: "s", pc_oauth_verifier: "v" }))).status).toBe(400);
    expect((await GET(makeCallbackRequest("?code=c&state=s", { pc_oauth_state: "s", pc_oauth_nonce: "n" }))).status).toBe(400);
  });

  it("returns 401 when Google token exchange fails or omits id_token", async () => {
    const { GET } = await import("./route");
    const cookies = { pc_oauth_state: "s", pc_oauth_nonce: "n", pc_oauth_verifier: "v" };

    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response("bad", { status: 400 })));
    expect((await GET(makeCallbackRequest("?code=c&state=s", cookies))).status).toBe(401);

    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({}), { status: 200 })));
    expect((await GET(makeCallbackRequest("?code=c&state=s", cookies))).status).toBe(401);
  });

  it("returns 401 when Google id_token fails signature verification", async () => {
    const { GET } = await import("./route");
    const cookies = { pc_oauth_state: "s", pc_oauth_nonce: "n", pc_oauth_verifier: "v" };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ id_token: "not-a-valid-jwt" }), { status: 200 })));
    expect((await GET(makeCallbackRequest("?code=c&state=s", cookies))).status).toBe(401);
  });
});
