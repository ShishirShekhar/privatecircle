import { describe, expect, it } from "vitest";
import {
  SynapseAdminClient,
  SynapseRequestError,
  buildMatrixUserId,
  isOpaqueMatrixUserId,
  normalizeMatrixDeviceId,
} from "./synapse-admin";

type RecordedCall = { url: string; method: string; headers: Headers; body: unknown };

function fakeFetch(handler: (call: RecordedCall) => Response): { fetchImpl: typeof fetch; calls: RecordedCall[] } {
  const calls: RecordedCall[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const rawBody = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    const call: RecordedCall = {
      url: String(input),
      method: init?.method ?? "GET",
      headers: new Headers(init?.headers),
      body: rawBody,
    };
    calls.push(call);
    return handler(call);
  };
  return { fetchImpl, calls };
}

describe("SynapseAdminClient", () => {
  it("generates unique, opaque, PII-free Matrix user IDs", () => {
    const first = buildMatrixUserId("localhost");
    const second = buildMatrixUserId("localhost");
    expect(first).not.toBe(second);
    expect(isOpaqueMatrixUserId(first)).toBe(true);
    expect(first).toMatch(/^@pc_[a-f0-9]{24}:localhost$/);
    expect(isOpaqueMatrixUserId("@alice:localhost")).toBe(false);
    expect(() => buildMatrixUserId("bad server")).toThrow();
  });

  it("validates Matrix device IDs", () => {
    expect(normalizeMatrixDeviceId("PC_abc123-XYZ")).toBe("PC_abc123-XYZ");
    expect(() => normalizeMatrixDeviceId("a")).toThrow();
    expect(() => normalizeMatrixDeviceId("bad/device")).toThrow();
  });

  it("provisions non-admin users without email or threepids", async () => {
    const { fetchImpl, calls } = fakeFetch(() => new Response("{}", { status: 200 }));
    const client = new SynapseAdminClient({
      baseUrl: "http://127.0.0.1:8008",
      serverName: "localhost",
      adminToken: "admin-secret-token",
      fetchImpl,
    });
    const matrixUserId = buildMatrixUserId("localhost");
    await client.ensureMatrixUser({ matrixUserId });

    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe("PUT");
    expect(calls[0].url).toContain(`/_synapse/admin/v2/users/${encodeURIComponent(matrixUserId)}`);
    expect(calls[0].headers.get("authorization")).toBe("Bearer admin-secret-token");
    expect(calls[0].body).toEqual({ admin: false, deactivated: false });
  });

  it("refuses to provision or login non-opaque user IDs", async () => {
    const { fetchImpl, calls } = fakeFetch(() => new Response("{}", { status: 200 }));
    const client = new SynapseAdminClient({
      baseUrl: "http://127.0.0.1:8008",
      serverName: "localhost",
      adminToken: "admin-secret-token",
      fetchImpl,
    });
    await expect(client.ensureMatrixUser({ matrixUserId: "@alice@example.com:localhost" })).rejects.toThrow("non-opaque");
    await expect(client.createMatrixDeviceSession({ matrixUserId: "@alice:localhost", matrixDeviceId: "PC_DEVICE1" })).rejects.toThrow("non-opaque");
    expect(calls).toHaveLength(0);
  });

  it("creates distinct device sessions using an ephemeral password with logout_devices=false", async () => {
    const matrixUserId = buildMatrixUserId("localhost");
    const { fetchImpl, calls } = fakeFetch((call) => {
      if (call.url.includes("/reset_password/")) {
        return new Response("{}", { status: 200 });
      }
      return new Response(
        JSON.stringify({
          user_id: matrixUserId,
          device_id: "PC_DEVICE_A",
          access_token: "device-a-token",
        }),
        { status: 200 },
      );
    });
    const client = new SynapseAdminClient({
      baseUrl: "http://127.0.0.1:8008",
      serverName: "localhost",
      adminToken: "admin-secret-token",
      fetchImpl,
    });

    const session = await client.createMatrixDeviceSession({
      matrixUserId,
      matrixDeviceId: "PC_DEVICE_A",
    });

    expect(session).toEqual({
      matrixUserId,
      matrixDeviceId: "PC_DEVICE_A",
      accessToken: "device-a-token",
    });
    expect(calls).toHaveLength(2);
    expect(calls[0].method).toBe("POST");
    expect(calls[0].url).toContain("/_synapse/admin/v1/reset_password/");
    expect(calls[0].headers.get("authorization")).toBe("Bearer admin-secret-token");
    const resetBody = calls[0].body as { new_password: string; logout_devices: boolean };
    expect(resetBody.logout_devices).toBe(false);
    expect(resetBody.new_password.length).toBeGreaterThanOrEqual(40);

    expect(calls[1].method).toBe("POST");
    expect(calls[1].url).toContain("/_matrix/client/v3/login");
    expect(calls[1].headers.get("authorization")).toBeNull();
    expect(calls[1].body).toMatchObject({
      type: "m.login.password",
      identifier: { type: "m.id.user", user: matrixUserId },
      password: resetBody.new_password,
      device_id: "PC_DEVICE_A",
    });
  });

  it("rejects mismatched device login responses and avoids leaking secrets in errors", async () => {
    const matrixUserId = buildMatrixUserId("localhost");
    const { fetchImpl } = fakeFetch((call) => {
      if (call.url.includes("/reset_password/")) {
        return new Response(JSON.stringify({ errcode: "M_FORBIDDEN", secret: "must-not-leak", retry_after_ms: 2500 }), { status: 403 });
      }
      return new Response("{}", { status: 200 });
    });
    const client = new SynapseAdminClient({
      baseUrl: "http://127.0.0.1:8008",
      serverName: "localhost",
      adminToken: "admin-secret-token",
      fetchImpl,
    });

    await expect(
      client.createMatrixDeviceSession({ matrixUserId, matrixDeviceId: "PC_DEVICE_1" }),
    ).rejects.toThrow(SynapseRequestError);
    await expect(
      client.createMatrixDeviceSession({ matrixUserId, matrixDeviceId: "PC_DEVICE_1" }),
    ).rejects.not.toThrow("must-not-leak");
    await expect(
      client.createMatrixDeviceSession({ matrixUserId, matrixDeviceId: "PC_DEVICE_1" }),
    ).rejects.toMatchObject({ status: 403, errcode: "M_FORBIDDEN", retryAfterMs: 2500 });

    const mismatchClient = new SynapseAdminClient({
      baseUrl: "http://127.0.0.1:8008",
      serverName: "localhost",
      adminToken: "admin-secret-token",
      fetchImpl: fakeFetch((call) => {
        if (call.url.includes("/reset_password/")) return new Response("{}", { status: 200 });
        return new Response(JSON.stringify({ user_id: matrixUserId, device_id: "WRONG", access_token: "tok" }), { status: 200 });
      }).fetchImpl,
    });
    await expect(
      mismatchClient.createMatrixDeviceSession({ matrixUserId, matrixDeviceId: "PC_DEVICE_1" }),
    ).rejects.toThrow("unexpected identity");
  });

  it("creates private invite-only Megolm-encrypted rooms with the creator token", async () => {
    const { fetchImpl, calls } = fakeFetch(() => new Response(JSON.stringify({ room_id: "!abc:localhost" }), { status: 200 }));
    const client = new SynapseAdminClient({
      baseUrl: "http://127.0.0.1:8008",
      serverName: "localhost",
      adminToken: "admin-secret-token",
      fetchImpl,
    });

    const result = await client.createEncryptedGroupRoom({ accessToken: "owner-token", name: "Team" });
    expect(result).toEqual({ roomId: "!abc:localhost" });
    expect(calls[0].headers.get("authorization")).toBe("Bearer owner-token");
    expect(calls[0].body).toMatchObject({
      visibility: "private",
      preset: "private_chat",
      is_direct: false,
      name: "Team",
      initial_state: [
        { type: "m.room.encryption", state_key: "", content: { algorithm: "m.megolm.v1.aes-sha2" } },
        { type: "m.room.history_visibility", state_key: "", content: { history_visibility: "joined" } },
        { type: "m.room.join_rules", state_key: "", content: { join_rule: "invite" } },
        { type: "m.room.guest_access", state_key: "", content: { guest_access: "forbidden" } },
      ],
    });
  });

  it("invites and joins using member tokens rather than the admin token", async () => {
    const invitee = buildMatrixUserId("localhost");
    const { fetchImpl, calls } = fakeFetch(() => new Response("{}", { status: 200 }));
    const client = new SynapseAdminClient({
      baseUrl: "http://127.0.0.1:8008",
      serverName: "localhost",
      adminToken: "admin-secret-token",
      fetchImpl,
    });

    await client.inviteAndJoinRoom({
      inviterAccessToken: "owner-token",
      inviteeAccessToken: "member-token",
      roomId: "!room1:localhost",
      inviteeMatrixUserId: invitee,
    });

    expect(calls).toHaveLength(2);
    expect(decodeURIComponent(calls[0].url)).toContain("/rooms/!room1:localhost/invite");
    expect(calls[0].headers.get("authorization")).toBe("Bearer owner-token");
    expect(calls[0].body).toEqual({ user_id: invitee });
    expect(decodeURIComponent(calls[1].url)).toContain("/rooms/!room1:localhost/join");
    expect(calls[1].headers.get("authorization")).toBe("Bearer member-token");
  });

  it("treats missing devices as already deleted", async () => {
    const { fetchImpl } = fakeFetch(() => new Response(JSON.stringify({ errcode: "M_NOT_FOUND" }), { status: 404 }));
    const client = new SynapseAdminClient({
      baseUrl: "http://127.0.0.1:8008",
      serverName: "localhost",
      adminToken: "admin-secret-token",
      fetchImpl,
    });
    await expect(client.deleteMatrixDevice({ matrixUserId: "@pc_000000000000000000000000:localhost", matrixDeviceId: "PC_OLD" })).resolves.toBeUndefined();
  });

  it("kicks a removed member using the owner token without involving the admin token", async () => {
    const target = buildMatrixUserId("localhost");
    const { fetchImpl, calls } = fakeFetch(() => new Response("{}", { status: 200 }));
    const client = new SynapseAdminClient({
      baseUrl: "http://127.0.0.1:8008",
      serverName: "localhost",
      adminToken: "admin-secret-token",
      fetchImpl,
    });
    await client.kickFromRoom({
      kickerAccessToken: "owner-token",
      roomId: "!room1:localhost",
      targetMatrixUserId: target,
      reason: "Removed by group owner",
    });
    expect(calls).toHaveLength(1);
    expect(decodeURIComponent(calls[0].url)).toContain("/rooms/!room1:localhost/kick");
    expect(calls[0].headers.get("authorization")).toBe("Bearer owner-token");
    expect(calls[0].body).toEqual({ user_id: target, reason: "Removed by group owner" });
  });
});
