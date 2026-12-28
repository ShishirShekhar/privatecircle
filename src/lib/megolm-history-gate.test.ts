import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import type { MatrixClient } from "matrix-js-sdk";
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
      // keep waiting
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("Matrix gateway did not become healthy in time.");
}

async function waitForCondition(predicate: () => Promise<boolean> | boolean, timeoutMs = 15_000, label = "condition") {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await predicate()) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

describe.skipIf(!enabled)("Megolm selective history and real E2EE proof", () => {
  const fileEnv = loadDotEnvLocal();
  const cfg = (key: string, fallback?: string) => process.env[key] || fileEnv[key] || fallback || "";

  const databaseUrl = cfg("DATABASE_URL");
  const synapseUrl = cfg("SYNAPSE_INTERNAL_URL", "http://127.0.0.1:8008");
  const serverName = cfg("SYNAPSE_SERVER_NAME", "localhost");
  const adminToken = cfg("SYNAPSE_ADMIN_TOKEN");
  const encryptionKey = cfg("MATRIX_TOKEN_ENCRYPTION_KEY");
  const encryptionKeyId = cfg("MATRIX_TOKEN_ENCRYPTION_KEY_ID", "v1");
  const signingSecret = cfg("GATEWAY_SIGNING_SECRET");
  const gatewayPort = 4198;
  const gatewayBase = `http://127.0.0.1:${gatewayPort}`;

  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let synapse: SynapseAdminClient;
  let gatewayProc: ChildProcess | null = null;
  let ownerClient: MatrixClient | null = null;
  let memberClient: MatrixClient | null = null;

  const createdUserIds: string[] = [];
  const createdGroupIds: string[] = [];
  const createdMatrixUsers: string[] = [];

  beforeAll(async () => {
    if (!databaseUrl || !adminToken || !encryptionKey || !signingSecret) {
      throw new Error("Missing DATABASE_URL, SYNAPSE_ADMIN_TOKEN, MATRIX_TOKEN_ENCRYPTION_KEY, or GATEWAY_SIGNING_SECRET.");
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
    ownerClient?.removeAllListeners();
    ownerClient?.stopClient();
    memberClient?.removeAllListeners();
    memberClient?.stopClient();
    if (gatewayProc) {
      gatewayProc.kill("SIGTERM");
      await new Promise((resolveExit) => gatewayProc?.once("exit", resolveExit));
    }
    for (const groupId of createdGroupIds) await db.delete(groups).where(eq(groups.id, groupId));
    for (const userId of createdUserIds) await db.delete(users).where(eq(users.id, userId));
    for (const matrixUserId of createdMatrixUsers) await synapse.deactivateMatrixUser(matrixUserId).catch(() => undefined);
    await pool?.end();
  }, 30_000);

  it("proves ciphertext-only transit, Megolm session rotation, and from_join key isolation with real Rust/WASM crypto", async () => {
    const sdk = await import("matrix-js-sdk");
    const store = createDrizzleProvisioningStore(db);
    const suffix = randomUUID().slice(0, 8);
    const now = new Date();
    const validFrom = new Date(now.getTime() - 60_000);
    const validUntil = new Date(now.getTime() + 60 * 60_000);

    const [owner] = await db
      .insert(users)
      .values({ googleSubject: `meg-owner-${suffix}`, email: `meg-owner-${suffix}@example.test`, emailNormalized: `meg-owner-${suffix}@example.test`, emailVerified: true, displayName: "Meg Owner" })
      .returning();
    const [member] = await db
      .insert(users)
      .values({ googleSubject: `meg-member-${suffix}`, email: `meg-member-${suffix}@example.test`, emailNormalized: `meg-member-${suffix}@example.test`, emailVerified: true, displayName: "Meg Member" })
      .returning();
    createdUserIds.push(owner.id, member.id);

    const [ownerDev] = await db
      .insert(devices)
      .values({ userId: owner.id, platformDeviceId: `PC_MOWN_${suffix}`, label: "Meg Owner Dev", verifiedAt: now })
      .returning();
    const [memberDev] = await db
      .insert(devices)
      .values({ userId: member.id, platformDeviceId: `PC_MMEM_${suffix}`, label: "Meg Member Dev", verifiedAt: now })
      .returning();

    const [group] = await db
      .insert(groups)
      .values({ name: `Meg Group ${suffix}`, ownerUserId: owner.id, timezone: "Asia/Kolkata" })
      .returning();
    createdGroupIds.push(group.id);

    await db.insert(groupMemberships).values({ groupId: group.id, userId: owner.id, role: "owner", historyAccess: "all_history", joinedAt: validFrom });
    const [cred] = await db
      .insert(dailyCredentials)
      .values({ groupId: group.id, localDate: `meg-${suffix}`, timezoneSnapshot: "Asia/Kolkata", validFrom, validUntil, verifier: "not-used", fingerprint: randomBytes(32).toString("hex"), status: "current" })
      .returning();

    const ownerId = await provisionGroupDeviceIdentity(store, synapse, { groupId: group.id, userId: owner.id, deviceId: ownerDev.id, encryptionKey, encryptionKeyId });
    createdMatrixUsers.push(ownerId.memberIdentity.matrixUserId);
    const { matrixRoomId } = await ensureGroupEncryptedRoom(store, synapse, {
      groupId: group.id,
      creatorEncryptedAccessToken: ownerId.deviceIdentity.encryptedAccessToken!,
      encryptionKey,
      encryptionKeyId,
    });
    const rawOwnerToken = decryptMatrixAccessToken(ownerId.deviceIdentity.encryptedAccessToken!, encryptionKey, encryptionKeyId);

    await db.insert(deviceGroupGrants).values({ deviceId: ownerDev.id, groupId: group.id, credentialId: cred.id, validFrom, validUntil });
    const ownerJwt = await createGatewayCredential(
      {
        userId: owner.id,
        deviceId: ownerDev.id,
        groupId: group.id,
        identityId: ownerId.deviceIdentity.id,
        matrixUserId: ownerId.memberIdentity.matrixUserId,
        matrixDeviceId: ownerId.deviceIdentity.matrixDeviceId,
        credentialId: cred.id,
      },
      signingSecret,
      validUntil,
    );

    // 1. Start Owner's REAL Rust/WASM Matrix client strictly through the gateway.
    let ownerReady = false;
    ownerClient = sdk.createClient({
      baseUrl: gatewayBase,
      accessToken: ownerJwt,
      userId: ownerId.memberIdentity.matrixUserId,
      deviceId: ownerId.deviceIdentity.matrixDeviceId,
      useAuthorizationHeader: true,
    });
    await ownerClient.initRustCrypto({ useIndexedDB: false });
    ownerClient.on(sdk.ClientEvent.Sync, (state) => {
      if (state === sdk.SyncState.Prepared || state === sdk.SyncState.Syncing) ownerReady = true;
    });
    await ownerClient.startClient({ initialSyncLimit: 20 });
    await waitForCondition(() => ownerReady, 20_000, "owner sync");

    expect(await ownerClient.getCrypto()!.isEncryptionEnabledInRoom(matrixRoomId)).toBe(true);

    // 2. Owner sends a REAL Megolm-encrypted pre-join message.
    const preJoinText = `PRE_JOIN_SECRET_PLAINTEXT_${suffix}`;
    const preJoinSent = await ownerClient.sendTextMessage(matrixRoomId, preJoinText);
    const encRoom = encodeURIComponent(matrixRoomId);

    // Verify Synapse stores ONLY ciphertext (never plaintext).
    const rawPreRes = await fetch(`${synapseUrl}/_matrix/client/v3/rooms/${encRoom}/event/${encodeURIComponent(preJoinSent.event_id)}`, {
      headers: { authorization: `Bearer ${rawOwnerToken}` },
    });
    expect(rawPreRes.status).toBe(200);
    const rawPreEvent = (await rawPreRes.json()) as { type: string; content: { algorithm?: string; session_id?: string } };
    expect(rawPreEvent.type).toBe("m.room.encrypted");
    expect(rawPreEvent.content.algorithm).toBe("m.megolm.v1.aes-sha2");
    expect(JSON.stringify(rawPreEvent)).not.toContain(preJoinText);

    // 3. Join Member with `from_join` AFTER the pre-join message.
    await new Promise((r) => setTimeout(r, 150));
    await db.insert(groupMemberships).values({ groupId: group.id, userId: member.id, role: "member", historyAccess: "from_join", joinedAt: new Date() });
    const memberId = await provisionGroupDeviceIdentity(store, synapse, { groupId: group.id, userId: member.id, deviceId: memberDev.id, encryptionKey, encryptionKeyId });
    createdMatrixUsers.push(memberId.memberIdentity.matrixUserId);
    await syncMemberIntoGroupRoom(synapse, {
      roomId: matrixRoomId,
      inviterEncryptedAccessToken: ownerId.deviceIdentity.encryptedAccessToken!,
      inviteeEncryptedAccessToken: memberId.deviceIdentity.encryptedAccessToken!,
      inviteeMatrixUserId: memberId.memberIdentity.matrixUserId,
      encryptionKey,
      encryptionKeyId,
    });
    await db.insert(deviceGroupGrants).values({ deviceId: memberDev.id, groupId: group.id, credentialId: cred.id, validFrom, validUntil });

    const memberJwt = await createGatewayCredential(
      {
        userId: member.id,
        deviceId: memberDev.id,
        groupId: group.id,
        identityId: memberId.deviceIdentity.id,
        matrixUserId: memberId.memberIdentity.matrixUserId,
        matrixDeviceId: memberId.deviceIdentity.matrixDeviceId,
        credentialId: cred.id,
      },
      signingSecret,
      validUntil,
    );

    // 4. Start Member's REAL Rust/WASM Matrix client strictly through the gateway.
    let memberReady = false;
    memberClient = sdk.createClient({
      baseUrl: gatewayBase,
      accessToken: memberJwt,
      userId: memberId.memberIdentity.matrixUserId,
      deviceId: memberId.deviceIdentity.matrixDeviceId,
      useAuthorizationHeader: true,
    });
    await memberClient.initRustCrypto({ useIndexedDB: false });
    memberClient.on(sdk.ClientEvent.Sync, (state) => {
      if (state === sdk.SyncState.Prepared || state === sdk.SyncState.Syncing) memberReady = true;
    });
    await memberClient.startClient({ initialSyncLimit: 20 });
    await waitForCondition(() => memberReady, 20_000, "member sync");

    // Wait until Owner sees the new member joined AND their device keys are uploaded.
    await waitForCondition(() => {
      const room = ownerClient?.getRoom(matrixRoomId);
      return room?.getMember(memberId.memberIdentity.matrixUserId)?.membership === "join";
    }, 20_000, "owner sees member join");
    await waitForCondition(async () => {
      const devicesMap = await ownerClient?.getCrypto()?.getUserDeviceInfo([memberId.memberIdentity.matrixUserId], true);
      const memberDevices = devicesMap?.get(memberId.memberIdentity.matrixUserId);
      return Boolean(memberDevices && memberDevices.size > 0);
    }, 20_000, "owner sees member device keys");

    // 5. Owner sends a post-join encrypted message -> Megolm MUST rotate session_id!
    const postJoinText = `POST_JOIN_VISIBLE_PLAINTEXT_${suffix}`;
    const postJoinSent = await ownerClient.sendTextMessage(matrixRoomId, postJoinText);

    const rawPostRes = await fetch(`${synapseUrl}/_matrix/client/v3/rooms/${encRoom}/event/${encodeURIComponent(postJoinSent.event_id)}`, {
      headers: { authorization: `Bearer ${rawOwnerToken}` },
    });
    expect(rawPostRes.status).toBe(200);
    const rawPostEvent = (await rawPostRes.json()) as { type: string; content: { algorithm?: string; session_id?: string } };
    expect(rawPostEvent.type).toBe("m.room.encrypted");
    expect(JSON.stringify(rawPostEvent)).not.toContain(postJoinText);

    // Crucial cryptographic proof: the post-join Megolm session differs from the pre-join session.
    expect(rawPostEvent.content.session_id).toBeTruthy();
    expect(rawPostEvent.content.session_id).not.toBe(rawPreEvent.content.session_id);

    // 6. Member MUST decrypt the post-join message via real Rust/WASM crypto through the gateway.
    await waitForCondition(async () => {
      const room = memberClient?.getRoom(matrixRoomId);
      const evt = room?.findEventById(postJoinSent.event_id);
      if (!evt) return false;
      await memberClient!.decryptEventIfNeeded(evt).catch(() => undefined);
      return evt.getType() === "m.room.message" && evt.getContent().body === postJoinText;
    }, 20_000, "member decrypts post-join message");

    // 7. Member MUST NOT be able to fetch or see the pre-join message.
    const memberPreRoom = memberClient.getRoom(matrixRoomId);
    expect(memberPreRoom?.findEventById(preJoinSent.event_id)).toBeUndefined();
    const memberFetchPre = await fetch(`${gatewayBase}/_matrix/client/v3/rooms/${encRoom}/event/${encodeURIComponent(preJoinSent.event_id)}`, {
      headers: { authorization: `Bearer ${memberJwt}` },
    });
    expect([403, 404]).toContain(memberFetchPre.status);
  }, 90_000);
});
