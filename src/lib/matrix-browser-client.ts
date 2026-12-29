"use client";

import type { MatrixClient, TimelineEvents } from "matrix-js-sdk";
import {
  buildEditMessageContent,
  buildReactionContent,
  buildTextMessageContent,
  buildTimelineMessages,
  cryptoDatabasePrefixFor,
  type ChatTimelineMessage,
} from "@/lib/matrix-browser-utils";

export type MatrixConnectionParams = {
  gatewayOrigin: string;
  gatewayCredential: string;
  groupId: string;
  deviceId: string;
  matrixUserId: string;
  matrixDeviceId: string;
  matrixRoomId: string;
};

export type CryptoHealth = {
  rustCryptoReady: boolean;
  roomEncrypted: boolean;
  crossSigningReady: boolean;
  secretStorageReady: boolean;
  keyBackupActive: boolean;
};

const activeClientLocks = new Map<string, Promise<void>>();
const transientRecoveryKeys = new WeakMap<MatrixClient, Uint8Array<ArrayBuffer>>();

/** Fast preflight check so a stopped gateway fails immediately instead of hanging inside WASM init. */
export async function checkGatewayHealth(gatewayOrigin: string, timeoutMs = 4_000): Promise<void> {
  const url = new URL("/healthz", gatewayOrigin).toString();
  let response: Response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
  } catch {
    throw new Error(`Matrix authorization gateway is unreachable at ${gatewayOrigin}. Start it with: npm run gateway:dev`);
  }
  if (!response.ok) {
    throw new Error(`Matrix authorization gateway health check failed (HTTP ${response.status}).`);
  }
}

/**
 * Creates a browser MatrixClient bound strictly to the PrivateCircle authorization gateway
 * and initializes Rust/WASM crypto in an isolated per-(group, device) IndexedDB store.
 * Serializes initialization per store prefix so React Strict Mode double-mounts cannot race.
 */
export async function createEncryptedGroupClient(params: MatrixConnectionParams): Promise<MatrixClient> {
  const prefix = cryptoDatabasePrefixFor(params.groupId, params.deviceId);
  const previous = activeClientLocks.get(prefix);
  if (previous) await previous.catch(() => undefined);

  let releaseLock!: () => void;
  activeClientLocks.set(
    prefix,
    new Promise<void>((resolve) => {
      releaseLock = resolve;
    }),
  );

  try {
    await checkGatewayHealth(params.gatewayOrigin);
    const sdk = await import("matrix-js-sdk");
    const holder: { client: MatrixClient | null } = { client: null };
    const client = sdk.createClient({
      baseUrl: params.gatewayOrigin,
      accessToken: params.gatewayCredential,
      userId: params.matrixUserId,
      deviceId: params.matrixDeviceId,
      useAuthorizationHeader: true,
      disableVoip: true,
      cryptoCallbacks: {
        getSecretStorageKey: async ({ keys }) => {
          const rawKey = holder.client ? transientRecoveryKeys.get(holder.client) : undefined;
          if (!rawKey) return null;
          const keyId = Object.keys(keys)[0];
          return keyId ? [keyId, rawKey] : null;
        },
      },
    });
    holder.client = client;

    await client.initRustCrypto({
      useIndexedDB: true,
      cryptoDatabasePrefix: prefix,
    });

    return client;
  } finally {
    releaseLock();
    activeClientLocks.delete(prefix);
  }
}

export async function inspectCryptoHealth(client: MatrixClient, roomId: string): Promise<CryptoHealth> {
  const crypto = client.getCrypto();
  if (!crypto) {
    return {
      rustCryptoReady: false,
      roomEncrypted: false,
      crossSigningReady: false,
      secretStorageReady: false,
      keyBackupActive: false,
    };
  }
  const [roomEncrypted, crossSigningReady, secretStorageReady, backupVersion] = await Promise.all([
    crypto.isEncryptionEnabledInRoom(roomId).catch(() => false),
    crypto.isCrossSigningReady().catch(() => false),
    crypto.isSecretStorageReady().catch(() => false),
    crypto.getActiveSessionBackupVersion().catch(() => null),
  ]);
  return {
    rustCryptoReady: true,
    roomEncrypted: Boolean(roomEncrypted),
    crossSigningReady: Boolean(crossSigningReady),
    secretStorageReady: Boolean(secretStorageReady),
    keyBackupActive: Boolean(backupVersion),
  };
}

async function assertRoomEncrypted(client: MatrixClient, roomId: string): Promise<void> {
  const crypto = client.getCrypto();
  if (!crypto) throw new Error("End-to-end encryption is not initialized.");
  const roomEncrypted = await crypto.isEncryptionEnabledInRoom(roomId);
  if (!roomEncrypted) throw new Error("Refusing to send event: room encryption is not confirmed.");
}

/** Sends a text message (optionally replying to another event) ONLY after confirming room encryption. */
export async function sendEncryptedGroupMessage(
  client: MatrixClient,
  roomId: string,
  text: string,
  options?: { replyToEventId?: string | null },
): Promise<void> {
  if (!text.trim()) return;
  await assertRoomEncrypted(client, roomId);
  const content = buildTextMessageContent(text, options?.replyToEventId);
  await client.sendMessage(roomId, content as unknown as TimelineEvents["m.room.message"]);
}

/** Sends an encrypted `m.replace` edit event for the caller's own message. */
export async function editEncryptedGroupMessage(
  client: MatrixClient,
  roomId: string,
  targetEventId: string,
  newText: string,
): Promise<void> {
  await assertRoomEncrypted(client, roomId);
  const content = buildEditMessageContent(targetEventId, newText);
  await client.sendMessage(roomId, content as unknown as TimelineEvents["m.room.message"]);
}

/** Sends an encrypted `m.reaction` annotation event. */
export async function sendEncryptedReaction(
  client: MatrixClient,
  roomId: string,
  targetEventId: string,
  key: string,
): Promise<void> {
  await assertRoomEncrypted(client, roomId);
  const sdk = await import("matrix-js-sdk");
  const content = buildReactionContent(targetEventId, key);
  await client.sendEvent(
    roomId,
    sdk.EventType.Reaction,
    content as unknown as TimelineEvents["m.reaction"],
  );
}

/** Redacts the caller's own message event on the homeserver. */
export async function redactGroupMessage(
  client: MatrixClient,
  roomId: string,
  targetEventId: string,
): Promise<void> {
  await client.redactEvent(roomId, targetEventId);
}

/** Best-effort typing notification through the gateway. */
export async function sendTypingIndicator(
  client: MatrixClient,
  roomId: string,
  isTyping: boolean,
): Promise<void> {
  await client.sendTyping(roomId, isTyping, isTyping ? 15_000 : 0).catch(() => undefined);
}

/** Best-effort read receipt for the latest timeline event from another user. */
export async function sendLatestReadReceipt(
  client: MatrixClient,
  roomId: string,
  currentUserId: string,
): Promise<void> {
  const room = client.getRoom(roomId);
  if (!room) return;
  const events = room.getLiveTimeline().getEvents();
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const evt = events[i];
    const id = evt.getId();
    if (id && !id.startsWith("~") && evt.getSender() !== currentUserId) {
      await client.sendReadReceipt(evt).catch(() => undefined);
      return;
    }
  }
}

export type RoomMemberPresence = {
  userId: string;
  displayName: string;
  presence: string;
};

export function extractRoomPresence(
  client: MatrixClient,
  roomId: string,
  currentUserId: string,
): RoomMemberPresence[] {
  const room = client.getRoom(roomId);
  if (!room) return [];
  return room.getJoinedMembers().map((member) => ({
    userId: member.userId,
    displayName: member.userId === currentUserId ? "You" : member.name || member.userId,
    presence: client.getUser(member.userId)?.presence ?? "offline",
  }));
}

export function extractRoomTypingUsers(
  client: MatrixClient,
  roomId: string,
  currentUserId: string,
): string[] {
  const room = client.getRoom(roomId);
  if (!room) return [];
  return room
    .getJoinedMembers()
    .filter((member) => member.userId !== currentUserId && member.typing)
    .map((member) => member.name || member.userId);
}

/**
 * Generates a fresh recovery key and bootstraps secret storage + encrypted Megolm key backup.
 * The returned encoded recovery key is shown once to the user and never sent to the app backend.
 */
export async function setupRecoveryKeyAndBackup(client: MatrixClient): Promise<{ encodedRecoveryKey: string }> {
  const crypto = client.getCrypto();
  if (!crypto) throw new Error("End-to-end encryption is not initialized.");
  const recoveryKey = await crypto.createRecoveryKeyFromPassphrase();
  if (!recoveryKey.encodedPrivateKey) {
    throw new Error("Could not generate an encoded recovery key.");
  }
  transientRecoveryKeys.set(client, recoveryKey.privateKey);
  try {
    await crypto.bootstrapSecretStorage({
      createSecretStorageKey: async () => recoveryKey,
      setupNewKeyBackup: true,
      setupNewSecretStorage: true,
    });
  } finally {
    transientRecoveryKeys.delete(client);
  }
  return { encodedRecoveryKey: recoveryKey.encodedPrivateKey };
}

/**
 * Attempts Matrix cross-signing bootstrap. Reports honestly when Synapse requires UIA
 * (which is handled as a separate verification gate).
 */
export async function tryBootstrapCrossSigning(client: MatrixClient): Promise<"ready" | "uia_required" | "failed"> {
  const crypto = client.getCrypto();
  if (!crypto) return "failed";
  if (await crypto.isCrossSigningReady().catch(() => false)) return "ready";
  try {
    await crypto.bootstrapCrossSigning({
      authUploadDeviceSigningKeys: async (makeRequest) => {
        await makeRequest({});
      },
    });
    return (await crypto.isCrossSigningReady().catch(() => false)) ? "ready" : "failed";
  } catch (error) {
    const httpStatus = (error as { httpStatus?: number; data?: { flows?: unknown } } | null)?.httpStatus;
    if (httpStatus === 401) return "uia_required";
    return "failed";
  }
}

export function extractRoomMessages(client: MatrixClient, roomId: string, currentUserId: string): ChatTimelineMessage[] {
  const room = client.getRoom(roomId);
  if (!room) return [];
  const events = room.getLiveTimeline().getEvents();
  const others = room.getJoinedMembers().filter((member) => member.userId !== currentUserId);
  const readCounts = new Map<string, number>();
  for (const event of events) {
    const id = event.getId();
    if (!id || event.getSender() !== currentUserId) continue;
    let count = 0;
    for (const member of others) {
      if (room.hasUserReadEvent(member.userId, id)) count += 1;
    }
    if (count > 0) readCounts.set(id, count);
  }
  return buildTimelineMessages(events, currentUserId, readCounts);
}

export function stopClientSafely(client: MatrixClient | null) {
  if (!client) return;
  try {
    client.removeAllListeners();
    client.stopClient();
  } catch {
    // Ignore teardown errors during unmount/disconnect.
  }
}
