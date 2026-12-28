"use client";

import type { MatrixClient } from "matrix-js-sdk";
import {
  cryptoDatabasePrefixFor,
  formatMatrixTimelineEvent,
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

/** Sends a text message ONLY after verifying Rust crypto is active and the room is encrypted. */
export async function sendEncryptedGroupMessage(client: MatrixClient, roomId: string, text: string): Promise<void> {
  const trimmed = text.trim();
  if (!trimmed) return;
  const crypto = client.getCrypto();
  if (!crypto) throw new Error("End-to-end encryption is not initialized.");
  const roomEncrypted = await crypto.isEncryptionEnabledInRoom(roomId);
  if (!roomEncrypted) throw new Error("Refusing to send message: room encryption is not confirmed.");
  await client.sendTextMessage(roomId, trimmed);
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
  const messages: ChatTimelineMessage[] = [];
  for (const event of room.getLiveTimeline().getEvents()) {
    const mapped = formatMatrixTimelineEvent(event, currentUserId);
    if (mapped) messages.push(mapped);
  }
  return messages.sort((a, b) => a.timestamp - b.timestamp);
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
