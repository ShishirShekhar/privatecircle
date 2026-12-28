import { describe, expect, it } from "vitest";
import { canAccessEvent, canAccessRoom, classifyMatrixRequest, filterMatrixUserMap, filterRoomEvents, filterSyncResponse } from "../../services/gateway/src/authorization";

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
    expect(classifyMatrixRequest("POST", "/_matrix/client/v3/rooms/%21room%3Aexample.org/receipt/m.read/%24event")).toMatchObject({ kind: "proxy", routeClass: "room_receipt" });
    expect(classifyMatrixRequest("POST", "/_matrix/client/v3/rooms/%21room%3Aexample.org/read_markers")).toMatchObject({ kind: "proxy", routeClass: "room_read_markers" });
  });

  it("does not allow room membership changes through the client gateway", () => {
    expect(classifyMatrixRequest("POST", "/_matrix/client/v3/rooms/%21room%3Aexample.org/join")).toMatchObject({ kind: "deny", reason: "membership_changes_are_app_managed" });
    expect(classifyMatrixRequest("PUT", "/_matrix/client/v3/rooms/%21room%3Aexample.org/state/m.room.history_visibility")).toMatchObject({ kind: "deny", reason: "room_state_is_app_managed" });
  });

  it("requires active membership and a current device grant", () => {
    const principal = { userId: "u1", deviceId: "d1", groupId: "g1", matrixUserId: "@pc_a:example.org", matrixDeviceId: "PC_D1" };
    const base = { userId: "u1", deviceId: "d1", groupId: "g1", matrixUserId: "@pc_a:example.org", matrixDeviceId: "PC_D1", activeMember: true, deviceGrant: true, historyAccess: "from_join" as const, joinedAt: 100 };
    expect(canAccessRoom(principal, base, 101)).toBe(true);
    expect(canAccessRoom(principal, { ...base, deviceGrant: false }, 101)).toBe(false);
    expect(canAccessRoom(principal, { ...base, activeMember: false }, 101)).toBe(false);
    expect(canAccessRoom({ ...principal, groupId: "g2" }, base, 101)).toBe(false);
    expect(canAccessRoom({ ...principal, deviceId: "d2" }, base, 101)).toBe(false);
    expect(canAccessRoom({ ...principal, matrixUserId: "@pc_other:example.org" }, base, 101)).toBe(false);
    expect(canAccessRoom({ ...principal, matrixDeviceId: "PC_OTHER" }, base, 101)).toBe(false);
  });

  it("filters prior events unless owner granted all history", () => {
    const events = [{ origin_server_ts: 99 }, { origin_server_ts: 100 }, { origin_server_ts: 101 }];
    const limited = { userId: "u1", deviceId: "d1", groupId: "g1", matrixUserId: "@pc_a:example.org", matrixDeviceId: "PC_D1", activeMember: true, deviceGrant: true, historyAccess: "from_join" as const, joinedAt: 100 };
    expect(filterRoomEvents(events, limited)).toEqual([{ origin_server_ts: 100 }, { origin_server_ts: 101 }]);
    expect(canAccessEvent({ ...limited, historyAccess: "all_history" }, 99)).toBe(true);
  });

  it("filters sync room sections to the bound group and its history grant", () => {
    const policy = { userId: "u1", deviceId: "d1", groupId: "g1", matrixUserId: "@pc_a:example.org", matrixDeviceId: "PC_D1", activeMember: true, deviceGrant: true, historyAccess: "from_join" as const, joinedAt: 100 };
    const response = { rooms: { join: { "!g1:example.org": { timeline: { events: [{ origin_server_ts: 99 }, { origin_server_ts: 100 }] } }, "!g2:example.org": { timeline: { events: [{ origin_server_ts: 100 }] } } } } };
    expect(filterSyncResponse(response, "!g1:example.org", policy).rooms.join).toEqual({ "!g1:example.org": { timeline: { events: [{ origin_server_ts: 100 }] } } });
  });

  it("limits encrypted key routing maps to identities in the current group", () => {
    expect(filterMatrixUserMap({ "@group-one:example.org": { PC_1: { ciphertext: "x" } }, "@group-two:example.org": { PC_2: { ciphertext: "y" } } }, new Set(["@group-one:example.org"]))).toEqual({ "@group-one:example.org": { PC_1: { ciphertext: "x" } } });
  });

  it("only classifies known key-management and SDK bootstrap routes", () => {
    expect(classifyMatrixRequest("POST", "/_matrix/client/v3/keys/query")).toMatchObject({ kind: "proxy", routeClass: "keys_query" });
    expect(classifyMatrixRequest("POST", "/_matrix/client/v3/keys/claim")).toMatchObject({ kind: "proxy", routeClass: "keys_claim" });
    expect(classifyMatrixRequest("POST", "/_matrix/client/v3/keys/signatures/upload")).toMatchObject({ kind: "proxy", routeClass: "own_identity_crypto" });
    expect(classifyMatrixRequest("POST", "/_matrix/client/v3/user/%40pc_a%3Alocalhost/filter")).toMatchObject({ kind: "proxy", routeClass: "filter", selfOnlyUser: true });
    expect(classifyMatrixRequest("GET", "/_matrix/client/v3/user/%40pc_a%3Alocalhost/account_data/m.direct")).toMatchObject({ kind: "proxy", routeClass: "account_data", selfOnlyUser: true });
    expect(classifyMatrixRequest("PUT", "/_matrix/client/v3/user/%40pc_a%3Alocalhost/rooms/%21room%3Alocalhost/account_data/m.tag")).toMatchObject({ kind: "proxy", routeClass: "room_account_data", selfOnlyUser: true, roomId: "!room:localhost", requiresRoomGrant: true });
    expect(classifyMatrixRequest("GET", "/_matrix/client/v3/user/%40pc_a%3Alocalhost/openid/request_token").kind).toBe("deny");
    expect(classifyMatrixRequest("PUT", "/_matrix/client/v3/presence/%40pc_a%3Alocalhost/status")).toMatchObject({ kind: "proxy", routeClass: "presence", selfOnlyUser: true });
    expect(classifyMatrixRequest("GET", "/_matrix/client/v3/presence/%40pc_b%3Alocalhost/status")).toMatchObject({ kind: "proxy", routeClass: "presence", selfOnlyUser: false });
    expect(classifyMatrixRequest("GET", "/_matrix/client/v3/pushrules/")).toMatchObject({ kind: "proxy", routeClass: "account" });
    expect(classifyMatrixRequest("PUT", "/_matrix/client/v3/pushrules/global/override/1")).toMatchObject({ kind: "deny", reason: "pushrules_are_read_only" });
    expect(classifyMatrixRequest("GET", "/_matrix/client/v3/rooms/%21r%3Alocalhost/../../_synapse/admin/v2/users")).toMatchObject({ kind: "deny", reason: "unsafe_path_encoding" });
    expect(classifyMatrixRequest("GET", "/_matrix/client/v3/rooms/%2521r%3Alocalhost/messages")).toMatchObject({ kind: "deny", reason: "unsafe_path_encoding" });
    expect(classifyMatrixRequest("GET", "/_matrix/client/v3/rooms/%2e%2e/messages")).toMatchObject({ kind: "deny", reason: "unsafe_path_encoding" });
    expect(classifyMatrixRequest("GET", "/_matrix/client/v3/keys/unknown").kind).toBe("deny");
    expect(classifyMatrixRequest("GET", "/_matrix/client/v3/keys/query").kind).toBe("deny");
    expect(classifyMatrixRequest("POST", "/_matrix/client/v3/account/password").kind).toBe("deny");
  });
});
