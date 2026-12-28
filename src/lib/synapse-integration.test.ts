import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as schema from "./db/schema";
import { dailyCredentials, deviceGroupGrants, devices, groupMemberships, groups, users } from "./db/schema";
import { createGatewayCredential } from "./gateway-credential";
import {
  createDrizzleProvisioningStore,
  ensureGroupEncryptedRoom,
  provisionGroupDeviceIdentity,
  syncMemberIntoGroupRoom,
} from "./matrix-provisioning";
import { decryptMatrixAccessToken } from "./matrix-token-crypto";
import { SynapseAdminClient } from "./synapse-admin";

const enabled = process.env.RUN_LOCAL_INTEGRATION === "1";

function loadDotEnvLocal(): Record<string, string> {
  const path = resolve(".env.local");
  if (!existsSync(path)) return {};
  return Object.fromEntries(
    readFileSync(path, "utf8")
      .split(/\r?\n/)
      .flatMap((line) => {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) return [];
        const idx = trimmed.indexOf("=");
        if (idx < 1) return [];
        return [[trimmed.slice(0, idx).trim(), trimmed.slice(idx + 1)]];
      }),
  );
}

async function waitForGateway(baseUrl: string, timeoutMs = 15_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/healthz`, { signal: AbortSignal.timeout(1_000) });
      if (res.ok) return;
    } catch {
      // keep waiting until ready
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("Matrix gateway did not become healthy in time.");
}

describe.skipIf(!enabled)("Synapse provisioning and gateway live integration", () => {
  const fileEnv = loadDotEnvLocal();
  const cfg = (key: string, fallback?: string) => process.env[key] || fileEnv[key] || fallback || "";

  const databaseUrl = cfg("DATABASE_URL");
  const synapseUrl = cfg("SYNAPSE_INTERNAL_URL", "http://127.0.0.1:8008");
  const serverName = cfg("SYNAPSE_SERVER_NAME", "localhost");
  const adminToken = cfg("SYNAPSE_ADMIN_TOKEN");
  const encryptionKey = cfg("MATRIX_TOKEN_ENCRYPTION_KEY");
  const encryptionKeyId = cfg("MATRIX_TOKEN_ENCRYPTION_KEY_ID", "v1");
  const signingSecret = cfg("GATEWAY_SIGNING_SECRET");
  const gatewayPort = 4199;
  const gatewayBase = `http://127.0.0.1:${gatewayPort}`;

  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let synapse: SynapseAdminClient;
  let gatewayProc: ChildProcess | null = null;

  const createdUserIds: string[] = [];
  const createdGroupIds: string[] = [];
  const createdMatrixUsers: string[] = [];

  beforeAll(async () => {
    if (!databaseUrl || !adminToken || !encryptionKey || !signingSecret) {
      throw new Error("Missing DATABASE_URL, SYNAPSE_ADMIN_TOKEN, MATRIX_TOKEN_ENCRYPTION_KEY, or GATEWAY_SIGNING_SECRET for integration test.");
    }
    pool = new Pool({ connectionString: databaseUrl });
    db = drizzle(pool, { schema });
    synapse = new SynapseAdminClient({ baseUrl: synapseUrl, serverName, adminToken });

    gatewayProc = spawn("npx", ["tsx", "services/gateway/src/index.ts"], {
      env: {
        ...process.env,
        DATABASE_URL: databaseUrl,
        GATEWAY_SIGNING_SECRET: signingSecret,
        MATRIX_TOKEN_ENCRYPTION_KEY: encryptionKey,
        MATRIX_TOKEN_ENCRYPTION_KEY_ID: encryptionKeyId,
        SYNAPSE_INTERNAL_URL: synapseUrl,
        APP_ORIGIN: "http://localhost:3000",
        GATEWAY_PORT: String(gatewayPort),
        GATEWAY_HOST: "127.0.0.1",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    await waitForGateway(gatewayBase);
  }, 30_000);

  afterAll(async () => {
    if (gatewayProc) {
      gatewayProc.kill("SIGTERM");
      await new Promise((resolveExit) => gatewayProc?.once("exit", resolveExit));
    }
    for (const groupId of createdGroupIds) {
      await db.delete(groups).where(eq(groups.id, groupId));
    }
    for (const userId of createdUserIds) {
      await db.delete(users).where(eq(users.id, userId));
    }
    for (const matrixUserId of createdMatrixUsers) {
      await synapse.deactivateMatrixUser(matrixUserId).catch(() => undefined);
    }
    await pool?.end();
  }, 30_000);

  it("provisions isolated identities/rooms and enforces gateway boundaries against live Synapse", async () => {
    const store = createDrizzleProvisioningStore(db);
    const suffix = randomUUID().slice(0, 8);
    const now = new Date();
    const validFrom = new Date(now.getTime() - 60_000);
    const validUntil = new Date(now.getTime() + 60 * 60_000);

    // 1. Seed users, devices, two groups (primary + outsider), memberships, and daily credentials.
    const [owner] = await db
      .insert(users)
      .values({ googleSubject: `it-owner-${suffix}`, email: `owner-${suffix}@example.test`, emailNormalized: `owner-${suffix}@example.test`, emailVerified: true, displayName: "IT Owner" })
      .returning();
    const [member] = await db
      .insert(users)
      .values({ googleSubject: `it-member-${suffix}`, email: `member-${suffix}@example.test`, emailNormalized: `member-${suffix}@example.test`, emailVerified: true, displayName: "IT Member" })
      .returning();
    const [outsider] = await db
      .insert(users)
      .values({ googleSubject: `it-outsider-${suffix}`, email: `outsider-${suffix}@example.test`, emailNormalized: `outsider-${suffix}@example.test`, emailVerified: true, displayName: "IT Outsider" })
      .returning();
    createdUserIds.push(owner.id, member.id, outsider.id);

    const [ownerDev1] = await db
      .insert(devices)
      .values({ userId: owner.id, platformDeviceId: `PC_OWN1_${suffix}`, label: "Owner Browser 1", verifiedAt: now })
      .returning();
    const [ownerDev2] = await db
      .insert(devices)
      .values({ userId: owner.id, platformDeviceId: `PC_OWN2_${suffix}`, label: "Owner Browser 2", verifiedAt: now })
      .returning();
    const [memberDev] = await db
      .insert(devices)
      .values({ userId: member.id, platformDeviceId: `PC_MEM1_${suffix}`, label: "Member Browser", verifiedAt: now })
      .returning();
    const [outsiderDev] = await db
      .insert(devices)
      .values({ userId: outsider.id, platformDeviceId: `PC_OUT1_${suffix}`, label: "Outsider Browser", verifiedAt: now })
      .returning();

    const [group] = await db
      .insert(groups)
      .values({ name: `IT Group ${suffix}`, ownerUserId: owner.id, timezone: "Asia/Kolkata" })
      .returning();
    const [outsiderGroup] = await db
      .insert(groups)
      .values({ name: `IT Outsider Group ${suffix}`, ownerUserId: outsider.id, timezone: "Asia/Kolkata" })
      .returning();
    createdGroupIds.push(group.id, outsiderGroup.id);

    await db.insert(groupMemberships).values([
      { groupId: group.id, userId: owner.id, role: "owner", historyAccess: "all_history", joinedAt: validFrom },
      { groupId: outsiderGroup.id, userId: outsider.id, role: "owner", historyAccess: "all_history", joinedAt: validFrom },
    ]);

    const [cred] = await db
      .insert(dailyCredentials)
      .values({ groupId: group.id, localDate: `it-${suffix}`, timezoneSnapshot: "Asia/Kolkata", validFrom, validUntil, verifier: "not-used", fingerprint: randomBytes(32).toString("hex"), status: "current" })
      .returning();
    const [outCred] = await db
      .insert(dailyCredentials)
      .values({ groupId: outsiderGroup.id, localDate: `it-${suffix}`, timezoneSnapshot: "Asia/Kolkata", validFrom, validUntil, verifier: "not-used", fingerprint: randomBytes(32).toString("hex"), status: "current" })
      .returning();

    // 2. Provision Owner (two distinct browser devices under ONE Matrix user) + encrypted room.
    const ownerId1 = await provisionGroupDeviceIdentity(store, synapse, { groupId: group.id, userId: owner.id, deviceId: ownerDev1.id, encryptionKey, encryptionKeyId });
    createdMatrixUsers.push(ownerId1.memberIdentity.matrixUserId);
    const ownerId2 = await provisionGroupDeviceIdentity(store, synapse, { groupId: group.id, userId: owner.id, deviceId: ownerDev2.id, encryptionKey, encryptionKeyId });

    expect(ownerId2.memberIdentity.matrixUserId).toBe(ownerId1.memberIdentity.matrixUserId);
    expect(ownerId2.deviceIdentity.matrixDeviceId).not.toBe(ownerId1.deviceIdentity.matrixDeviceId);
    const rawOwnerToken1 = decryptMatrixAccessToken(ownerId1.deviceIdentity.encryptedAccessToken!, encryptionKey, encryptionKeyId);
    const rawOwnerToken2 = decryptMatrixAccessToken(ownerId2.deviceIdentity.encryptedAccessToken!, encryptionKey, encryptionKeyId);
    expect(rawOwnerToken1).not.toBe(rawOwnerToken2);
    expect(ownerId1.deviceIdentity.encryptedAccessToken).not.toContain(rawOwnerToken1);

    const { matrixRoomId, created } = await ensureGroupEncryptedRoom(store, synapse, {
      groupId: group.id,
      creatorEncryptedAccessToken: ownerId1.deviceIdentity.encryptedAccessToken!,
      encryptionKey,
      encryptionKeyId,
    });
    expect(created).toBe(true);
    expect(matrixRoomId.startsWith("!")).toBe(true);

    // Provision Outsider group and room.
    const outIdentity = await provisionGroupDeviceIdentity(store, synapse, { groupId: outsiderGroup.id, userId: outsider.id, deviceId: outsiderDev.id, encryptionKey, encryptionKeyId });
    createdMatrixUsers.push(outIdentity.memberIdentity.matrixUserId);
    const { matrixRoomId: outsiderRoomId } = await ensureGroupEncryptedRoom(store, synapse, {
      groupId: outsiderGroup.id,
      creatorEncryptedAccessToken: outIdentity.deviceIdentity.encryptedAccessToken!,
      encryptionKey,
      encryptionKeyId,
    });

    await db.insert(deviceGroupGrants).values([
      { deviceId: ownerDev1.id, groupId: group.id, credentialId: cred.id, validFrom, validUntil },
      { deviceId: outsiderDev.id, groupId: outsiderGroup.id, credentialId: outCred.id, validFrom, validUntil },
    ]);

    const ownerJwt = await createGatewayCredential(
      {
        userId: owner.id,
        deviceId: ownerDev1.id,
        groupId: group.id,
        identityId: ownerId1.deviceIdentity.id,
        matrixUserId: ownerId1.memberIdentity.matrixUserId,
        matrixDeviceId: ownerId1.deviceIdentity.matrixDeviceId,
        credentialId: cred.id,
      },
      signingSecret,
      validUntil,
    );

    // 3. Gateway rejects unauthenticated, query-token, and raw Synapse-token requests.
    expect((await fetch(`${gatewayBase}/_matrix/client/v3/sync`)).status).toBe(401);
    expect((await fetch(`${gatewayBase}/_matrix/client/v3/sync?access_token=${rawOwnerToken1}`)).status).toBe(401);
    expect((await fetch(`${gatewayBase}/_matrix/client/v3/sync`, { headers: { authorization: `Bearer ${rawOwnerToken1}` } })).status).toBe(401);

    // 4. Gateway proxies authorized /whoami and encrypted event send through Synapse.
    const whoamiRes = await fetch(`${gatewayBase}/_matrix/client/v3/account/whoami`, {
      headers: { authorization: `Bearer ${ownerJwt}` },
    });
    expect(whoamiRes.status).toBe(200);
    expect(await whoamiRes.json()).toMatchObject({
      user_id: ownerId1.memberIdentity.matrixUserId,
      device_id: ownerId1.deviceIdentity.matrixDeviceId,
    });

    // Send a pre-join ciphertext envelope (no plaintext message body).
    const encRoom = encodeURIComponent(matrixRoomId);
    const preJoinSend = await fetch(`${gatewayBase}/_matrix/client/v3/rooms/${encRoom}/send/m.room.encrypted/txn_pre_${suffix}`, {
      method: "PUT",
      headers: { authorization: `Bearer ${ownerJwt}`, "content-type": "application/json" },
      body: JSON.stringify({
        algorithm: "m.megolm.v1.aes-sha2",
        ciphertext: "PRE_JOIN_CIPHERTEXT_ENVELOPE",
        device_id: ownerId1.deviceIdentity.matrixDeviceId,
        sender_key: "dummy-sender-key",
        session_id: "sess-pre",
      }),
    });
    expect(preJoinSend.status).toBe(200);
    const { event_id: preJoinEventId } = (await preJoinSend.json()) as { event_id: string };

    // 5. Add member with from_join history access AFTER pre-join message.
    await new Promise((r) => setTimeout(r, 100));
    const memberJoinedAt = new Date();
    await db.insert(groupMemberships).values({
      groupId: group.id,
      userId: member.id,
      role: "member",
      historyAccess: "from_join",
      joinedAt: memberJoinedAt,
    });
    const memberIdentity = await provisionGroupDeviceIdentity(store, synapse, {
      groupId: group.id,
      userId: member.id,
      deviceId: memberDev.id,
      encryptionKey,
      encryptionKeyId,
    });
    createdMatrixUsers.push(memberIdentity.memberIdentity.matrixUserId);
    await syncMemberIntoGroupRoom(synapse, {
      roomId: matrixRoomId,
      inviterEncryptedAccessToken: ownerId1.deviceIdentity.encryptedAccessToken!,
      inviteeEncryptedAccessToken: memberIdentity.deviceIdentity.encryptedAccessToken!,
      inviteeMatrixUserId: memberIdentity.memberIdentity.matrixUserId,
      encryptionKey,
      encryptionKeyId,
    });
    await db.insert(deviceGroupGrants).values({
      deviceId: memberDev.id,
      groupId: group.id,
      credentialId: cred.id,
      validFrom,
      validUntil,
    });

    await new Promise((r) => setTimeout(r, 100));
    const postJoinSend = await fetch(`${gatewayBase}/_matrix/client/v3/rooms/${encRoom}/send/m.room.encrypted/txn_post_${suffix}`, {
      method: "PUT",
      headers: { authorization: `Bearer ${ownerJwt}`, "content-type": "application/json" },
      body: JSON.stringify({
        algorithm: "m.megolm.v1.aes-sha2",
        ciphertext: "POST_JOIN_CIPHERTEXT_ENVELOPE",
        device_id: ownerId1.deviceIdentity.matrixDeviceId,
        sender_key: "dummy-sender-key",
        session_id: "sess-post",
      }),
    });
    expect(postJoinSend.status).toBe(200);
    const { event_id: postJoinEventId } = (await postJoinSend.json()) as { event_id: string };

    const memberJwt = await createGatewayCredential(
      {
        userId: member.id,
        deviceId: memberDev.id,
        groupId: group.id,
        identityId: memberIdentity.deviceIdentity.id,
        matrixUserId: memberIdentity.memberIdentity.matrixUserId,
        matrixDeviceId: memberIdentity.deviceIdentity.matrixDeviceId,
        credentialId: cred.id,
      },
      signingSecret,
      validUntil,
    );

    // 6. Verify from_join filtering on /messages and /sync.
    const messagesRes = await fetch(`${gatewayBase}/_matrix/client/v3/rooms/${encRoom}/messages?dir=b&limit=20`, {
      headers: { authorization: `Bearer ${memberJwt}` },
    });
    expect(messagesRes.status).toBe(200);
    const messagesBody = (await messagesRes.json()) as { chunk: Array<{ event_id: string }> };
    const eventIds = messagesBody.chunk.map((e) => e.event_id);
    expect(eventIds).toContain(postJoinEventId);
    expect(eventIds).not.toContain(preJoinEventId);

    const syncRes = await fetch(`${gatewayBase}/_matrix/client/v3/sync?timeout=0`, {
      headers: { authorization: `Bearer ${memberJwt}` },
    });
    expect(syncRes.status).toBe(200);
    const syncBody = (await syncRes.json()) as { rooms?: { join?: Record<string, { timeline?: { events?: Array<{ event_id: string }> } }> } };
    expect(Object.keys(syncBody.rooms?.join ?? {})).toEqual([matrixRoomId]);
    const syncEventIds = syncBody.rooms?.join?.[matrixRoomId]?.timeline?.events?.map((e) => e.event_id) ?? [];
    expect(syncEventIds).not.toContain(preJoinEventId);

    // 6b. Verify no admin bot joined the encrypted room and room state is Megolm + invite-only.
    const joinedRes = await fetch(`${gatewayBase}/_matrix/client/v3/rooms/${encRoom}/joined_members`, {
      headers: { authorization: `Bearer ${ownerJwt}` },
    });
    expect(joinedRes.status).toBe(200);
    const joinedBody = (await joinedRes.json()) as { joined: Record<string, unknown> };
    expect(Object.keys(joinedBody.joined).sort()).toEqual(
      [ownerId1.memberIdentity.matrixUserId, memberIdentity.memberIdentity.matrixUserId].sort(),
    );

    const encStateRes = await fetch(`${gatewayBase}/_matrix/client/v3/rooms/${encRoom}/state/m.room.encryption`, {
      headers: { authorization: `Bearer ${ownerJwt}` },
    });
    expect(encStateRes.status).toBe(200);
    expect(await encStateRes.json()).toMatchObject({ algorithm: "m.megolm.v1.aes-sha2" });

    const devicesRes = await fetch(`${gatewayBase}/_matrix/client/v3/devices`, {
      headers: { authorization: `Bearer ${ownerJwt}` },
    });
    expect(devicesRes.status).toBe(200);
    const devicesBody = (await devicesRes.json()) as { devices: Array<{ device_id: string }> };
    expect(devicesBody.devices.map((d) => d.device_id).sort()).toEqual(
      [ownerId1.deviceIdentity.matrixDeviceId, ownerId2.deviceIdentity.matrixDeviceId].sort(),
    );

    // 7. Verify cross-group room, key-query, admin, search, and membership bypass denials.
    expect((await fetch(`${gatewayBase}/_matrix/client/v3/rooms/${encodeURIComponent(outsiderRoomId)}/messages?dir=b`, { headers: { authorization: `Bearer ${memberJwt}` } })).status).toBe(403);
    expect((await fetch(`${gatewayBase}/_matrix/client/v3/keys/query`, {
      method: "POST",
      headers: { authorization: `Bearer ${memberJwt}`, "content-type": "application/json" },
      body: JSON.stringify({ device_keys: { [outIdentity.memberIdentity.matrixUserId]: [] } }),
    })).status).toBe(403);
    expect((await fetch(`${gatewayBase}/_matrix/client/v3/keys/claim`, {
      method: "POST",
      headers: { authorization: `Bearer ${memberJwt}`, "content-type": "application/json" },
      body: JSON.stringify({ one_time_keys: { [outIdentity.memberIdentity.matrixUserId]: { [outIdentity.deviceIdentity.matrixDeviceId]: "signed_curve25519" } } }),
    })).status).toBe(403);
    expect((await fetch(`${gatewayBase}/_matrix/client/v3/sendToDevice/m.room_key/txn_cross_${suffix}`, {
      method: "PUT",
      headers: { authorization: `Bearer ${memberJwt}`, "content-type": "application/json" },
      body: JSON.stringify({ messages: { [outIdentity.memberIdentity.matrixUserId]: { "*": { algorithm: "m.olm.v1.curve25519-aes-sha2" } } } }),
    })).status).toBe(403);
    expect((await fetch(`${gatewayBase}/_matrix/client/v3/rooms/${encRoom}/join`, { method: "POST", headers: { authorization: `Bearer ${memberJwt}` } })).status).toBe(403);
    expect((await fetch(`${gatewayBase}/_matrix/client/v3/rooms/${encRoom}/state/m.room.history_visibility`, { method: "PUT", headers: { authorization: `Bearer ${memberJwt}`, "content-type": "application/json" }, body: JSON.stringify({ history_visibility: "world_readable" }) })).status).toBe(403);
    expect((await fetch(`${gatewayBase}/_synapse/admin/v2/users`, { headers: { authorization: `Bearer ${memberJwt}` } })).status).toBe(404);
    expect((await fetch(`${gatewayBase}/_matrix/client/v3/search`, { method: "POST", headers: { authorization: `Bearer ${memberJwt}`, "content-type": "application/json" }, body: "{}" })).status).toBe(403);
    expect((await fetch(`${gatewayBase}/_matrix/client/v3/rooms/${encRoom}/%2e%2e/%2e%2e/_synapse/admin/v2/users`, { headers: { authorization: `Bearer ${memberJwt}` } })).status).toBe(403);
    expect((await fetch(`${gatewayBase}/_matrix/client/v3/rooms/%2521room%3Alocalhost/messages`, { headers: { authorization: `Bearer ${memberJwt}` } })).status).toBe(403);

    // 7b. Verify SDK bootstrap routes, self-only account boundaries, receipts, typing, pagination, and event/context filtering.
    const encMember = encodeURIComponent(memberIdentity.memberIdentity.matrixUserId);
    const encOwner = encodeURIComponent(ownerId1.memberIdentity.matrixUserId);
    const filterRes = await fetch(`${gatewayBase}/_matrix/client/v3/user/${encMember}/filter`, {
      method: "POST",
      headers: { authorization: `Bearer ${memberJwt}`, "content-type": "application/json" },
      body: JSON.stringify({ room: { timeline: { limit: 10 } } }),
    });
    expect(filterRes.status).toBe(200);
    expect((await fetch(`${gatewayBase}/_matrix/client/v3/user/${encOwner}/filter`, {
      method: "POST",
      headers: { authorization: `Bearer ${memberJwt}`, "content-type": "application/json" },
      body: "{}",
    })).status).toBe(403);
    expect((await fetch(`${gatewayBase}/_matrix/client/v3/user/${encOwner}/account_data/m.direct`, {
      headers: { authorization: `Bearer ${memberJwt}` },
    })).status).toBe(403);
    expect((await fetch(`${gatewayBase}/_matrix/client/v3/user/${encMember}/rooms/${encRoom}/account_data/m.tag`, {
      method: "PUT",
      headers: { authorization: `Bearer ${memberJwt}`, "content-type": "application/json" },
      body: JSON.stringify({ tags: {} }),
    })).status).toBe(200);
    expect((await fetch(`${gatewayBase}/_matrix/client/v3/pushrules/`, { headers: { authorization: `Bearer ${memberJwt}` } })).status).toBe(200);
    expect((await fetch(`${gatewayBase}/_matrix/client/v3/pushrules/global/override/rule1`, { method: "PUT", headers: { authorization: `Bearer ${memberJwt}`, "content-type": "application/json" }, body: "{}" })).status).toBe(403);
    expect((await fetch(`${gatewayBase}/_matrix/client/v3/presence/${encMember}/status`, { method: "PUT", headers: { authorization: `Bearer ${memberJwt}`, "content-type": "application/json" }, body: JSON.stringify({ presence: "online" }) })).status).toBe(200);
    expect((await fetch(`${gatewayBase}/_matrix/client/v3/presence/${encOwner}/status`, { method: "PUT", headers: { authorization: `Bearer ${memberJwt}`, "content-type": "application/json" }, body: JSON.stringify({ presence: "offline" }) })).status).toBe(403);
    expect((await fetch(`${gatewayBase}/_matrix/client/v3/rooms/${encRoom}/typing/${encMember}`, { method: "PUT", headers: { authorization: `Bearer ${memberJwt}`, "content-type": "application/json" }, body: JSON.stringify({ typing: true, timeout: 5000 }) })).status).toBe(200);
    expect((await fetch(`${gatewayBase}/_matrix/client/v3/rooms/${encRoom}/receipt/m.read/${encodeURIComponent(postJoinEventId)}`, { method: "POST", headers: { authorization: `Bearer ${memberJwt}`, "content-type": "application/json" }, body: "{}" })).status).toBe(200);
    expect([403, 404]).toContain((await fetch(`${gatewayBase}/_matrix/client/v3/rooms/${encRoom}/event/${encodeURIComponent(preJoinEventId)}`, { headers: { authorization: `Bearer ${memberJwt}` } })).status);
    expect([403, 404]).toContain((await fetch(`${gatewayBase}/_matrix/client/v3/rooms/${encRoom}/context/${encodeURIComponent(preJoinEventId)}`, { headers: { authorization: `Bearer ${memberJwt}` } })).status);
    expect((await fetch(`${gatewayBase}/_matrix/client/v3/rooms/${encRoom}/event/${encodeURIComponent(postJoinEventId)}`, { headers: { authorization: `Bearer ${memberJwt}` } })).status).toBe(200);
    const postCtxRes = await fetch(`${gatewayBase}/_matrix/client/v3/rooms/${encRoom}/context/${encodeURIComponent(postJoinEventId)}`, { headers: { authorization: `Bearer ${memberJwt}` } });
    expect(postCtxRes.status).toBe(200);
    const postCtxBody = (await postCtxRes.json()) as { events_before?: Array<{ event_id: string }> };
    expect((postCtxBody.events_before ?? []).map((e) => e.event_id)).not.toContain(preJoinEventId);

    // Pagination must never leak pre-join events even when stepping backward via `from` token.
    const page1 = (await (await fetch(`${gatewayBase}/_matrix/client/v3/rooms/${encRoom}/messages?dir=b&limit=1`, { headers: { authorization: `Bearer ${memberJwt}` } })).json()) as { end?: string; chunk: Array<{ event_id: string }> };
    if (page1.end) {
      const page2 = (await (await fetch(`${gatewayBase}/_matrix/client/v3/rooms/${encRoom}/messages?dir=b&limit=20&from=${encodeURIComponent(page1.end)}`, { headers: { authorization: `Bearer ${memberJwt}` } })).json()) as { chunk: Array<{ event_id: string }> };
      expect(page2.chunk.map((e) => e.event_id)).not.toContain(preJoinEventId);
    }

    // Check Synapse's live key-backup creation route works through the gateway.
    const backupVerRes = await fetch(`${gatewayBase}/_matrix/client/v3/room_keys/version`, {
      method: "POST",
      headers: { authorization: `Bearer ${memberJwt}`, "content-type": "application/json" },
      body: JSON.stringify({ algorithm: "m.megolm_backup.v1.curve25519-aes-sha2", auth_data: { public_key: "dummy-pub-key" } }),
    });
    expect(backupVerRes.status).toBe(200);
    const { version } = (await backupVerRes.json()) as { version: string };
    expect((await fetch(`${gatewayBase}/_matrix/client/v3/room_keys/version/${encodeURIComponent(version)}`, { headers: { authorization: `Bearer ${memberJwt}` } })).status).toBe(200);

    // 8. Verify revoking the daily grant immediately blocks further traffic.
    await db.update(deviceGroupGrants).set({ revokedAt: new Date() }).where(eq(deviceGroupGrants.deviceId, memberDev.id));
    expect((await fetch(`${gatewayBase}/_matrix/client/v3/sync?timeout=0`, { headers: { authorization: `Bearer ${memberJwt}` } })).status).toBe(403);
  }, 60_000);
});
