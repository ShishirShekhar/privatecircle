export type DevicePrincipal = { userId: string; deviceId: string };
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
    if (action === "send" && method.toUpperCase() !== "PUT") return { kind: "deny", status: 403, reason: "invalid_send_method" };
    return { kind: "proxy", roomId, requiresRoomGrant: true, routeClass: `room_${action}` };
  }
  if (segments.includes("sync")) return { kind: "proxy", roomId: null, requiresRoomGrant: false, routeClass: "sync" };
  if (segments.includes("sendToDevice")) return { kind: "proxy", roomId: null, requiresRoomGrant: false, routeClass: "to_device" };
  if (segments.includes("keys") || segments.includes("devices") || segments.includes("openid")) return { kind: "proxy", roomId: null, requiresRoomGrant: false, routeClass: "device_crypto" };
  if (["profile", "account", "capabilities", "versions", "whoami", "logout"].some((name) => segments.includes(name))) {
    return { kind: "proxy", roomId: null, requiresRoomGrant: false, routeClass: "account" };
  }
  return { kind: "deny", status: 403, reason: "route_not_allowlisted" };
}

export type RoomPolicy = { activeMember: boolean; deviceGrant: boolean; historyAccess: "from_join" | "all_history"; joinedAt: number };

export function canAccessRoom(principal: DevicePrincipal, policy: RoomPolicy | null, now: number): boolean {
  return Boolean(principal.userId && principal.deviceId && policy?.activeMember && policy.deviceGrant && policy.joinedAt <= now);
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

/**
 * E2EE caveat: to-device payloads are Olm-encrypted, so a gateway cannot inspect the
 * enclosed room_id. The only safe default is to hold these messages until the client
 * crypto policy or a stronger per-group identity model can isolate the target session.
 */
export function allowOpaqueToDeviceDelivery(unlockedGroupCount: number, activeGroupCount: number) {
  return activeGroupCount > 0 && unlockedGroupCount === activeGroupCount;
}
