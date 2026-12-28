import { describe, expect, it } from "vitest";
import { canAccessEvent, canAccessRoom, classifyMatrixRequest, filterRoomEvents } from "../../services/gateway/src/authorization";

describe("Matrix gateway authorization policy", () => {
  it("fails closed for admin, search, media, and unknown routes", () => {
    expect(classifyMatrixRequest("GET", "/_synapse/admin/v2/users").kind).toBe("deny");
    expect(classifyMatrixRequest("POST", "/_matrix/client/v3/search").kind).toBe("deny");
    expect(classifyMatrixRequest("GET", "/_matrix/media/v3/download/a/b").kind).toBe("deny");
    expect(classifyMatrixRequest("GET", "/_matrix/client/v3/unknown").kind).toBe("deny");
  });

  it("requires a room-bound grant for room-specific Matrix operations", () => {
    expect(classifyMatrixRequest("GET", "/_matrix/client/v3/rooms/%21room%3Aexample.org/messages")).toMatchObject({ kind: "proxy", roomId: "!room:example.org", requiresRoomGrant: true });
    expect(classifyMatrixRequest("PUT", "/_matrix/client/v3/rooms/%21room%3Aexample.org/send/m.room.encrypted/txn1")).toMatchObject({ kind: "proxy", requiresRoomGrant: true });
  });

  it("does not allow room membership changes through the client gateway", () => {
    expect(classifyMatrixRequest("POST", "/_matrix/client/v3/rooms/%21room%3Aexample.org/join")).toMatchObject({ kind: "deny", reason: "membership_changes_are_app_managed" });
  });

  it("requires active membership and a current device grant", () => {
    const principal = { userId: "u1", deviceId: "d1", groupId: "g1", matrixUserId: "@pc_a:example.org", matrixDeviceId: "PC_D1" };
    const base = { groupId: "g1", matrixUserId: "@pc_a:example.org", matrixDeviceId: "PC_D1", activeMember: true, deviceGrant: true, historyAccess: "from_join" as const, joinedAt: 100 };
    expect(canAccessRoom(principal, base, 101)).toBe(true);
    expect(canAccessRoom(principal, { ...base, deviceGrant: false }, 101)).toBe(false);
    expect(canAccessRoom(principal, { ...base, activeMember: false }, 101)).toBe(false);
    expect(canAccessRoom({ ...principal, groupId: "g2" }, base, 101)).toBe(false);
    expect(canAccessRoom({ ...principal, matrixDeviceId: "PC_OTHER" }, base, 101)).toBe(false);
  });

  it("filters prior events unless owner granted all history", () => {
    const events = [{ origin_server_ts: 99 }, { origin_server_ts: 100 }, { origin_server_ts: 101 }];
    const limited = { groupId: "g1", matrixUserId: "@pc_a:example.org", matrixDeviceId: "PC_D1", activeMember: true, deviceGrant: true, historyAccess: "from_join" as const, joinedAt: 100 };
    expect(filterRoomEvents(events, limited)).toEqual([{ origin_server_ts: 100 }, { origin_server_ts: 101 }]);
    expect(canAccessEvent({ ...limited, historyAccess: "all_history" }, 99)).toBe(true);
  });
});
