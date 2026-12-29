import Fastify, { LogController, type FastifyRequest } from "fastify";
import rateLimit from "@fastify/rate-limit";
import { createHash } from "node:crypto";
import { Pool } from "pg";
import { assertMatrixTokenEncryptionKey, decryptMatrixAccessToken } from "../../../src/lib/matrix-token-crypto";
import { verifyGatewayCredential } from "../../../src/lib/gateway-credential";
import { canAccessEvent, canAccessRoom, classifyMatrixRequest, filterMatrixUserMap, filterSyncResponse, type RoomPolicy } from "./authorization";

const required = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required to start the Matrix gateway`);
  return value;
};

const databaseUrl = required("DATABASE_URL");
const signingSecret = required("GATEWAY_SIGNING_SECRET");
const matrixEncryptionKey = required("MATRIX_TOKEN_ENCRYPTION_KEY");
assertMatrixTokenEncryptionKey(matrixEncryptionKey);
const matrixEncryptionKeyId = process.env.MATRIX_TOKEN_ENCRYPTION_KEY_ID ?? "v1";
const synapseUrl = new URL(required("SYNAPSE_INTERNAL_URL"));
const appOrigin = new URL(process.env.APP_ORIGIN ?? "http://localhost:3000").origin;
const port = Number(process.env.GATEWAY_PORT ?? "4100");
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("GATEWAY_PORT is invalid");

const database = new Pool({ connectionString: databaseUrl, max: 10, idleTimeoutMillis: 30_000 });
const app = Fastify({
  bodyLimit: 1_048_576,
  logController: new LogController({ disableRequestLogging: true }),
  logger: { redact: ["req.headers.authorization", "req.headers.cookie"] },
});
app.register(rateLimit, {
  max: 1200,
  timeWindow: 60_000,
  keyGenerator: (request) => {
    const token = bearerToken(request);
    return token ? createHash("sha256").update(token).digest("hex") : request.ip;
  },
});

app.addHook("onSend", async (request, reply, payload) => {
  if (request.headers.origin === appOrigin) {
    reply.header("access-control-allow-origin", appOrigin).header("vary", "Origin").header("access-control-expose-headers", "etag, retry-after");
  }
  return payload;
});

type AuthorizedIdentity = {
  encryptedAccessToken: string;
  matrixRoomId: string;
  policy: RoomPolicy;
};

function bearerToken(request: FastifyRequest) {
  const value = request.headers.authorization;
  if (!value?.startsWith("Bearer ") || value.length > 8192) return null;
  return value.slice(7);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function matrixUserIdsInPath(path: string) {
  return path.split("/").map((part) => {
    try { return decodeURIComponent(part); } catch { return part; }
  }).filter((part) => part.startsWith("@"));
}

function filterTimeline(response: Record<string, unknown>, policy: RoomPolicy, routeClass: string) {
  if (policy.historyAccess === "all_history") return response;
  if (routeClass === "room_event") {
    if (typeof response.origin_server_ts !== "number" || !canAccessEvent(policy, response.origin_server_ts)) return null;
    return response;
  }
  if (Array.isArray(response.chunk)) response.chunk = response.chunk.filter((event) => isObject(event) && typeof event.origin_server_ts === "number" && canAccessEvent(policy, event.origin_server_ts));
  if (isObject(response.event)) {
    if (typeof response.event.origin_server_ts !== "number" || !canAccessEvent(policy, response.event.origin_server_ts)) return null;
  }
  for (const key of ["events_before", "events_after"]) {
    if (Array.isArray(response[key])) response[key] = (response[key] as unknown[]).filter((event) => isObject(event) && typeof event.origin_server_ts === "number" && canAccessEvent(policy, event.origin_server_ts));
  }
  return response;
}

async function readJsonBounded(response: Response, maxBytes = 16 * 1024 * 1024) {
  if (!response.body) throw new Error("Homeserver response body is empty");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new Error("Homeserver response exceeded the gateway limit");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
}

async function loadAuthorizedIdentity(claims: NonNullable<Awaited<ReturnType<typeof verifyGatewayCredential>>>) {
  const result = await database.query<{
    encrypted_access_token: string | null;
    matrix_room_id: string | null;
    history_access: "from_join" | "all_history";
    joined_at: Date;
  }>(
    `select gdi.encrypted_access_token, g.matrix_room_id, gm.history_access, gm.joined_at
       from group_device_identities gdi
       join group_member_identities gmi on gmi.id = gdi.identity_id
       join devices d on d.id = gdi.device_id
       join groups g on g.id = gmi.group_id
       join group_memberships gm on gm.group_id = gmi.group_id and gm.user_id = gmi.user_id
       join device_group_grants grant_row on grant_row.device_id = d.id and grant_row.group_id = gmi.group_id
       join daily_group_credentials daily on daily.id = grant_row.credential_id
      where gdi.id = $1 and gmi.group_id = $2 and gdi.device_id = $3
        and gmi.matrix_user_id = $4 and gdi.matrix_device_id = $5
        and gmi.status = 'provisioned' and gmi.revoked_at is null
        and gdi.status = 'provisioned' and gdi.revoked_at is null
        and gmi.user_id = $6 and d.user_id = $6 and d.verified_at is not null and d.revoked_at is null
        and g.status = 'active' and gm.status = 'active'
        and grant_row.credential_id = $7 and grant_row.revoked_at is null
        and grant_row.valid_from <= now() and grant_row.valid_until > now()
        and daily.valid_from <= now() and daily.valid_until > now()
      limit 1`,
    [claims.identityId, claims.groupId, claims.deviceId, claims.matrixUserId, claims.matrixDeviceId, claims.userId, claims.credentialId],
  );
  const row = result.rows[0];
  if (!row?.encrypted_access_token || !row.matrix_room_id) return null;
  return {
    encryptedAccessToken: row.encrypted_access_token,
    matrixRoomId: row.matrix_room_id,
    policy: {
      userId: claims.userId,
      deviceId: claims.deviceId,
      groupId: claims.groupId,
      matrixUserId: claims.matrixUserId,
      matrixDeviceId: claims.matrixDeviceId,
      activeMember: true,
      deviceGrant: true,
      historyAccess: row.history_access,
      joinedAt: row.joined_at.getTime(),
    } satisfies RoomPolicy,
  } satisfies AuthorizedIdentity;
}

async function groupMatrixUserIds(groupId: string) {
  const result = await database.query<{ matrix_user_id: string }>(
    `select distinct gmi.matrix_user_id
       from group_device_identities gdi
       join group_member_identities gmi on gmi.id = gdi.identity_id
       join devices d on d.id = gdi.device_id
       join group_memberships gm on gm.group_id = gmi.group_id and gm.user_id = gmi.user_id
      where gmi.group_id = $1 and gmi.status = 'provisioned' and gmi.revoked_at is null
        and gdi.status = 'provisioned' and gdi.revoked_at is null
        and d.verified_at is not null and d.revoked_at is null and gm.status = 'active'`,
    [groupId],
  );
  return new Set(result.rows.map((row) => row.matrix_user_id));
}

function filterTargets(routeClass: string, body: unknown, allowedUserIds: ReadonlySet<string>) {
  if (!isObject(body)) return { body, denied: false };
  const field = routeClass === "to_device" ? "messages" : routeClass === "keys_query" ? "device_keys" : routeClass === "keys_claim" ? "one_time_keys" : null;
  if (!field) return { body, denied: false };
  const targets = filterMatrixUserMap(body[field], allowedUserIds);
  if (Object.keys(targets).length === 0) return { body, denied: true };
  return { body: { ...body, [field]: targets }, denied: false };
}

app.get("/healthz", async () => ({ status: "ok" }));
app.options("/_matrix/*", async (request, reply) => {
  if (request.headers.origin !== appOrigin) return reply.code(403).send();
  return reply.code(204)
    .header("access-control-allow-origin", appOrigin)
    .header("access-control-allow-methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
    .header("access-control-allow-headers", "authorization, content-type")
    .header("access-control-max-age", "600")
    .header("vary", "Origin")
    .send();
});

app.route({
  method: ["GET", "POST", "PUT", "PATCH", "DELETE"],
  url: "/_matrix/*",
  handler: async (request, reply) => {
    const requestUrl = new URL(request.url, "http://gateway.invalid");
    const path = requestUrl.pathname;
    const decision = classifyMatrixRequest(request.method, path);
    if (decision.kind === "deny") return reply.code(decision.status).send({ errcode: "M_FORBIDDEN", error: decision.reason });
    if (requestUrl.searchParams.has("access_token")) return reply.code(401).send({ errcode: "M_MISSING_TOKEN", error: "Use a gateway bearer credential." });

    // Matrix server capability discovery is public by protocol; it does not expose group data.
    if (path === "/_matrix/client/versions" && request.method === "GET") {
      const upstream = new URL(path, synapseUrl);
      const response = await fetch(upstream, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(10_000), redirect: "manual" });
      if (!response.ok || response.status >= 300) return reply.code(502).send({ errcode: "M_UNKNOWN", error: "Homeserver discovery failed." });
      return reply.header("cache-control", "no-store").send(await response.json());
    }

    const token = bearerToken(request);
    if (!token) return reply.code(401).send({ errcode: "M_MISSING_TOKEN", error: "A gateway credential is required." });
    const claims = await verifyGatewayCredential(token, signingSecret);
    if (!claims) return reply.code(401).send({ errcode: "M_UNKNOWN_TOKEN", error: "Gateway credential is invalid or expired." });
    const identity = await loadAuthorizedIdentity(claims);
    if (!identity) return reply.code(403).send({ errcode: "M_FORBIDDEN", error: "Group access is not active for this device." });
    if (decision.roomId && (decision.roomId !== identity.matrixRoomId || !canAccessRoom(claims, identity.policy, Date.now()))) {
      return reply.code(403).send({ errcode: "M_FORBIDDEN", error: "This group identity cannot access that room." });
    }

    const pathUserIds = matrixUserIdsInPath(path);
    if (decision.selfOnlyUser && pathUserIds.some((userId) => userId !== claims.matrixUserId)) {
      return reply.code(403).send({ errcode: "M_FORBIDDEN", error: "This operation is restricted to your own group identity." });
    }
    if (pathUserIds.length > 0 || decision.routeClass === "presence") {
      const allowed = await groupMatrixUserIds(claims.groupId);
      if (pathUserIds.some((userId) => !allowed.has(userId))) return reply.code(403).send({ errcode: "M_FORBIDDEN", error: "This group identity cannot access that user." });
    }

    let body = request.body;
    if (["to_device", "keys_query", "keys_claim"].includes(decision.routeClass)) {
      const allowed = await groupMatrixUserIds(claims.groupId);
      const filtered = filterTargets(decision.routeClass, body, allowed);
      if (filtered.denied) return reply.code(403).send({ errcode: "M_FORBIDDEN", error: "The request has no permitted group identity targets." });
      body = filtered.body;
    }

    let matrixAccessToken: string;
    try {
      matrixAccessToken = decryptMatrixAccessToken(identity.encryptedAccessToken, matrixEncryptionKey, matrixEncryptionKeyId);
    } catch {
      request.log.error({ identityId: claims.identityId }, "Matrix upstream credential could not be decrypted");
      return reply.code(503).send({ errcode: "M_UNAVAILABLE", error: "Group identity credential is unavailable." });
    }

    requestUrl.searchParams.delete("access_token");
    requestUrl.searchParams.delete("user_id");
    requestUrl.searchParams.delete("device_id");
    const upstreamUrl = new URL(`${path}${requestUrl.search}`, synapseUrl);
    const headers = new Headers();
    const contentType = request.headers["content-type"];
    const accept = request.headers.accept;
    if (typeof contentType === "string") headers.set("content-type", contentType);
    if (typeof accept === "string") headers.set("accept", accept);
    headers.set("authorization", `Bearer ${matrixAccessToken}`);

    let upstreamResponse: Response;
    try {
      upstreamResponse = await fetch(upstreamUrl, {
        method: request.method,
        headers,
        body: request.method === "GET" || request.method === "HEAD" ? undefined : Buffer.isBuffer(body) ? new Uint8Array(body) : JSON.stringify(body ?? {}),
        signal: AbortSignal.timeout(130_000),
        redirect: "manual",
      });
    } catch {
      return reply.code(502).send({ errcode: "M_UNAVAILABLE", error: "Homeserver is unavailable." });
    }
    if (upstreamResponse.status >= 300 && upstreamResponse.status < 400) return reply.code(502).send({ errcode: "M_UNKNOWN", error: "Homeserver redirects are not accepted." });

    const responseType = upstreamResponse.headers.get("content-type") ?? "application/json";
    if (!responseType.includes("json")) return reply.code(502).send({ errcode: "M_UNKNOWN", error: "Unexpected homeserver response type." });
    let payload: unknown;
    try { payload = await readJsonBounded(upstreamResponse); } catch { return reply.code(502).send({ errcode: "M_UNKNOWN", error: "Homeserver response was invalid or too large." }); }

    if (decision.routeClass === "sync" && isObject(payload)) {
      payload = filterSyncResponse(payload as { rooms?: Record<string, Record<string, { timeline?: { events?: { origin_server_ts?: number }[] } }>> }, identity.matrixRoomId, identity.policy);
    } else if (["room_messages", "room_relations", "room_context", "room_event"].includes(decision.routeClass) && isObject(payload)) {
      payload = filterTimeline(payload, identity.policy, decision.routeClass);
      if (!payload) return reply.code(404).send({ errcode: "M_NOT_FOUND", error: "Event is not available." });
    } else if (decision.routeClass === "keys_query" && isObject(payload)) {
      const allowed = await groupMatrixUserIds(claims.groupId);
      payload.device_keys = filterMatrixUserMap(payload.device_keys, allowed);
      payload.master_keys = filterMatrixUserMap(payload.master_keys, allowed);
      payload.self_signing_keys = filterMatrixUserMap(payload.self_signing_keys, allowed);
    } else if (decision.routeClass === "keys_claim" && isObject(payload)) {
      const allowed = await groupMatrixUserIds(claims.groupId);
      payload.one_time_keys = filterMatrixUserMap(payload.one_time_keys, allowed);
    }

    if (
      decision.routeClass === "room_send" &&
      request.method === "PUT" &&
      upstreamResponse.ok &&
      path.includes("/send/m.room.encrypted/")
    ) {
      database
        .query(
          `update groups
              set last_message_at = now(),
                  warning_sent_at = null,
                  scheduled_deletion_at = null
            where id = $1 and status = 'active'`,
          [claims.groupId],
        )
        .catch(() => {
          request.log.warn({ groupId: claims.groupId }, "Failed to record message activity timestamp");
        });
    }

    reply.header("cache-control", "no-store").header("content-type", responseType);
    return reply.code(upstreamResponse.status).send(payload);
  },
});

app.addHook("onClose", async () => { await database.end(); });

app.listen({ host: process.env.GATEWAY_HOST ?? "127.0.0.1", port }).catch((error: unknown) => {
  app.log.error(error, "Matrix gateway failed to start");
  process.exitCode = 1;
});
