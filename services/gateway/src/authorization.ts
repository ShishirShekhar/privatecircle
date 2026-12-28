export type DevicePrincipal = { userId: string; deviceId: string; groupId: string; matrixUserId: string; matrixDeviceId: string };
export type MatrixRequestDecision =
  | { kind: "proxy"; roomId: string | null; requiresRoomGrant: boolean; routeClass: string }
  | { kind: "deny"; status: 403 | 404; reason: string };

const forbiddenPrefixes = ["/_synapse/admin", "/_matrix/client/v3/search", "/_matrix/media", "/_matrix/client/v1/media"];

function pathSegments(pathname: string) {
  return pathname.split("/").filter(Boolean).map((segment) => {
    try { return decodeURIComponent(segment); } catch { return segment; }
  });
}

/** Classifies a Matrix request before proxying. Unknown/non-client routes fail closed. */
export function classifyMatrixRequest(method: string, pathname: string): MatrixRequestDecision {
  const verb = method.toUpperCase();
  if (forbiddenPrefixes.some((prefix) => pathname.startsWith(prefix))) return { kind: "deny", status: 403, reason: "route_not_available_to_clients" };
  if (!pathname.startsWith("/_matrix/client/")) return { kind: "deny", status: 404, reason: "unknown_route" };
  const segments = pathSegments(pathname);
  const roomsIndex = segments.indexOf("rooms");
  if (roomsIndex >= 0 && segments[roomsIndex + 1]) {
    const roomId = segments[roomsIndex + 1];
    const action = segments[roomsIndex + 2] ?? "room";
    if (["join", "invite", "kick", "ban", "unban", "forget", "upgrade"].includes(action)) {
      return { kind: "deny", status: 403, reason: "membership_changes_are_app_managed" };
    }
    if (!["send", "state", "messages", "event", "context", "relations", "receipt", "typing", "read_markers", "redact", "members", "joined_members"].includes(action)) return { kind: "deny", status: 403, reason: "room_route_not_allowlisted" };
    if (action === "state" && method.toUpperCase() !== "GET") return { kind: "deny", status: 403, reason: "room_state_is_app_managed" };
    if (["send", "redact", "typing"].includes(action) && verb !== "PUT") return { kind: "deny", status: 403, reason: "invalid_room_method" };
    if (["receipt", "read_markers"].includes(action) && verb !== "POST") return { kind: "deny", status: 403, reason: "invalid_room_method" };
    if (["messages", "event", "context", "relations", "members", "joined_members"].includes(action) && verb !== "GET") return { kind: "deny", status: 403, reason: "invalid_room_method" };
    return { kind: "proxy", roomId, requiresRoomGrant: true, routeClass: `room_${action}` };
  }
  if (segments.includes("sync")) return verb === "GET" ? { kind: "proxy", roomId: null, requiresRoomGrant: false, routeClass: "sync" } : { kind: "deny", status: 403, reason: "invalid_sync_method" };
  if (segments.includes("sendToDevice")) return verb === "PUT" ? { kind: "proxy", roomId: null, requiresRoomGrant: false, routeClass: "to_device" } : { kind: "deny", status: 403, reason: "invalid_to_device_method" };
  if (segments.includes("room_keys")) return ["GET", "POST", "PUT", "DELETE"].includes(verb) ? { kind: "proxy", roomId: null, requiresRoomGrant: false, routeClass: "own_identity_crypto" } : { kind: "deny", status: 403, reason: "invalid_room_keys_method" };
  const keysIndex = segments.indexOf("keys");
  if (keysIndex >= 0) {
    const action = segments[keysIndex + 1];
    if (["query", "claim"].includes(action)) return verb === "POST" ? { kind: "proxy", roomId: null, requiresRoomGrant: false, routeClass: `keys_${action}` } : { kind: "deny", status: 403, reason: "invalid_key_query_method" };
    if (action === "upload" || action === "device_signing") return verb === "POST" ? { kind: "proxy", roomId: null, requiresRoomGrant: false, routeClass: "own_identity_crypto" } : { kind: "deny", status: 403, reason: "invalid_key_upload_method" };
    if (action === "signatures" && segments[keysIndex + 2] === "upload") return verb === "POST" ? { kind: "proxy", roomId: null, requiresRoomGrant: false, routeClass: "own_identity_crypto" } : { kind: "deny", status: 403, reason: "invalid_key_upload_method" };
    if (action === "backup") return ["GET", "POST", "PUT", "DELETE"].includes(verb) ? { kind: "proxy", roomId: null, requiresRoomGrant: false, routeClass: "own_identity_crypto" } : { kind: "deny", status: 403, reason: "invalid_key_backup_method" };
    return { kind: "deny", status: 403, reason: "device_crypto_route_not_allowlisted" };
  }
  if (segments.includes("filter")) return ["GET", "POST"].includes(verb) ? { kind: "proxy", roomId: null, requiresRoomGrant: false, routeClass: "account" } : { kind: "deny", status: 403, reason: "invalid_filter_method" };
  if (segments.includes("pushrules")) return verb === "GET" ? { kind: "proxy", roomId: null, requiresRoomGrant: false, routeClass: "account" } : { kind: "deny", status: 403, reason: "pushrules_are_read_only" };
  if (segments.includes("devices")) return verb === "GET" ? { kind: "proxy", roomId: null, requiresRoomGrant: false, routeClass: "devices" } : { kind: "deny", status: 403, reason: "device_management_is_app_managed" };
  if (segments.includes("presence")) return ["GET", "PUT"].includes(verb) ? { kind: "proxy", roomId: null, requiresRoomGrant: false, routeClass: "presence" } : { kind: "deny", status: 403, reason: "invalid_presence_method" };
  if (segments.includes("profile")) return verb === "GET" ? { kind: "proxy", roomId: null, requiresRoomGrant: false, routeClass: "account" } : { kind: "deny", status: 403, reason: "profile_is_app_managed" };
  if (segments.includes("account_data")) return ["GET", "PUT", "DELETE"].includes(verb) ? { kind: "proxy", roomId: null, requiresRoomGrant: false, routeClass: "account" } : { kind: "deny", status: 403, reason: "invalid_account_data_method" };
  if (["capabilities", "versions", "whoami"].some((name) => segments.includes(name))) {
    return verb === "GET" ? { kind: "proxy", roomId: null, requiresRoomGrant: false, routeClass: "account" } : { kind: "deny", status: 403, reason: "invalid_account_method" };
  }
  return { kind: "deny", status: 403, reason: "route_not_allowlisted" };
}

export type RoomPolicy = { userId: string; deviceId: string; groupId: string; matrixUserId: string; matrixDeviceId: string; activeMember: boolean; deviceGrant: boolean; historyAccess: "from_join" | "all_history"; joinedAt: number };

export function canAccessRoom(principal: DevicePrincipal, policy: RoomPolicy | null, now: number): boolean {
  return Boolean(
    principal.userId && principal.deviceId && principal.groupId && principal.matrixUserId && principal.matrixDeviceId &&
    policy?.activeMember && policy.deviceGrant && policy.joinedAt <= now &&
    principal.userId === policy.userId && principal.deviceId === policy.deviceId && principal.groupId === policy.groupId &&
    principal.matrixUserId === policy.matrixUserId && principal.matrixDeviceId === policy.matrixDeviceId,
  );
}

export function canAccessEvent(policy: RoomPolicy, eventTimestamp: number): boolean {
  if (policy.historyAccess === "all_history") return true;
  return eventTimestamp >= policy.joinedAt;
}

/** Filter room timelines in /sync and /messages responses after the room-level grant check. */
export function filterRoomEvents<T extends { origin_server_ts?: number }>(events: T[], policy: RoomPolicy): T[] {
  if (policy.historyAccess === "all_history") return events;
  return events.filter((event) => typeof event.origin_server_ts === "number" && canAccessEvent(policy, event.origin_server_ts));
}

type MatrixEvent = { origin_server_ts?: number };
type RoomSyncData = { timeline?: { events?: MatrixEvent[] } };

/** Keep only this identity's group room in every /sync room section. */
export function filterSyncResponse<T extends { rooms?: Record<string, Record<string, RoomSyncData>> }>(response: T, roomId: string, policy: RoomPolicy): T {
  if (!response.rooms) return response;
  for (const section of Object.keys(response.rooms)) {
    const rooms = response.rooms[section];
    for (const candidateRoomId of Object.keys(rooms)) {
      if (candidateRoomId !== roomId) delete rooms[candidateRoomId];
      else if (rooms[candidateRoomId].timeline?.events) {
        rooms[candidateRoomId].timeline!.events = filterRoomEvents(rooms[candidateRoomId].timeline!.events!, policy);
      }
    }
  }
  return response;
}

/** Restrict Matrix user-ID maps to identities in this group without inspecting ciphertext. */
export function filterMatrixUserMap(value: unknown, allowedUserIds: ReadonlySet<string>) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter(([userId]) => allowedUserIds.has(userId)));
}
