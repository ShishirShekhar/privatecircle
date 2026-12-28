import { randomBytes } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { decryptMatrixAccessToken } from "./matrix-token-crypto";
import {
  ensureGroupEncryptedRoom,
  ensureGroupMemberIdentity,
  provisionGroupDeviceIdentity,
  type DeviceIdentityRecord,
  type MemberIdentityRecord,
  type ProvisioningStore,
} from "./matrix-provisioning";

function createMemoryStore(options?: {
  activeMember?: boolean;
  activeDevice?: { id: string; platformDeviceId: string } | null;
  groupRoom?: { name: string; matrixRoomId: string | null; status: string } | null;
}) {
  const memberIdentities = new Map<string, MemberIdentityRecord>();
  const deviceIdentities = new Map<string, DeviceIdentityRecord>();
  let groupRoom = options?.groupRoom ?? { name: "Alpha", matrixRoomId: null, status: "active" };

  const store: ProvisioningStore = {
    async isActiveMember() {
      return options?.activeMember ?? true;
    },
    async getActiveDevice() {
      return options?.activeDevice === undefined ? { id: "dev-1", platformDeviceId: "PC_DEVICE1" } : options.activeDevice;
    },
    async findMemberIdentity(groupId, userId) {
      return memberIdentities.get(`${groupId}:${userId}`) ?? null;
    },
    async insertPendingMemberIdentity(groupId, userId, matrixUserId) {
      const key = `${groupId}:${userId}`;
      const existing = memberIdentities.get(key);
      if (existing) return existing;
      const record: MemberIdentityRecord = { id: `mi-${memberIdentities.size + 1}`, groupId, userId, matrixUserId, status: "pending", revokedAt: null };
      memberIdentities.set(key, record);
      return record;
    },
    async markMemberIdentityProvisioned(id) {
      for (const row of memberIdentities.values()) {
        if (row.id === id && !row.revokedAt) row.status = "provisioned";
      }
    },
    async findDeviceIdentity(identityId, deviceId) {
      return deviceIdentities.get(`${identityId}:${deviceId}`) ?? null;
    },
    async insertPendingDeviceIdentity(identityId, deviceId, matrixDeviceId) {
      const key = `${identityId}:${deviceId}`;
      const existing = deviceIdentities.get(key);
      if (existing) return existing;
      const record: DeviceIdentityRecord = {
        id: `di-${deviceIdentities.size + 1}`,
        identityId,
        deviceId,
        matrixDeviceId,
        encryptedAccessToken: null,
        status: "pending",
        revokedAt: null,
      };
      deviceIdentities.set(key, record);
      return record;
    },
    async markDeviceIdentityProvisioned(id, encryptedAccessToken) {
      for (const row of deviceIdentities.values()) {
        if (row.id === id && !row.revokedAt) {
          row.encryptedAccessToken = encryptedAccessToken;
          row.status = "provisioned";
        }
      }
    },
    async getGroupRoom() {
      return groupRoom;
    },
    async setGroupRoomIfMissing(_groupId, matrixRoomId) {
      if (!groupRoom.matrixRoomId) groupRoom = { ...groupRoom, matrixRoomId };
      return groupRoom.matrixRoomId!;
    },
  };

  return { store, memberIdentities, deviceIdentities };
}

describe("Matrix identity and room provisioning", () => {
  const key = randomBytes(32).toString("base64");

  it("provisions one Matrix user per group/member and encrypts distinct device tokens idempotently", async () => {
    const { store } = createMemoryStore();
    const synapse = {
      configuredServerName: "localhost",
      ensureMatrixUser: vi.fn(async () => undefined),
      createMatrixDeviceSession: vi.fn(async ({ matrixUserId, matrixDeviceId }: { matrixUserId: string; matrixDeviceId: string }) => ({
        matrixUserId,
        matrixDeviceId,
        accessToken: "raw-matrix-secret-token",
      })),
    };

    const first = await provisionGroupDeviceIdentity(store, synapse, {
      groupId: "g1",
      userId: "u1",
      deviceId: "dev-1",
      encryptionKey: key,
      encryptionKeyId: "v1",
    });

    expect(first.memberIdentity.status).toBe("provisioned");
    expect(first.deviceIdentity.status).toBe("provisioned");
    expect(first.deviceIdentity.encryptedAccessToken).not.toContain("raw-matrix-secret-token");
    expect(decryptMatrixAccessToken(first.deviceIdentity.encryptedAccessToken!, key, "v1")).toBe("raw-matrix-secret-token");

    const second = await provisionGroupDeviceIdentity(store, synapse, {
      groupId: "g1",
      userId: "u1",
      deviceId: "dev-1",
      encryptionKey: key,
      encryptionKeyId: "v1",
    });

    expect(second.memberIdentity.matrixUserId).toBe(first.memberIdentity.matrixUserId);
    expect(synapse.ensureMatrixUser).toHaveBeenCalledTimes(1);
    expect(synapse.createMatrixDeviceSession).toHaveBeenCalledTimes(1);
  });

  it("rejects inactive members, missing devices, and revoked identities", async () => {
    const synapse = {
      configuredServerName: "localhost",
      ensureMatrixUser: vi.fn(async () => undefined),
      createMatrixDeviceSession: vi.fn(),
    };

    const inactive = createMemoryStore({ activeMember: false });
    await expect(ensureGroupMemberIdentity(inactive.store, synapse, { groupId: "g1", userId: "u1" })).rejects.toThrow("inactive");

    const noDevice = createMemoryStore({ activeDevice: null });
    await expect(
      provisionGroupDeviceIdentity(noDevice.store, synapse, {
        groupId: "g1",
        userId: "u1",
        deviceId: "dev-x",
        encryptionKey: key,
        encryptionKeyId: "v1",
      }),
    ).rejects.toThrow("revoked browser device");

    const revoked = createMemoryStore();
    const row = await revoked.store.insertPendingMemberIdentity("g1", "u1", "@pc_000000000000000000000000:localhost");
    row.revokedAt = new Date();
    await expect(ensureGroupMemberIdentity(revoked.store, synapse, { groupId: "g1", userId: "u1" })).rejects.toThrow("revoked");
    expect(synapse.ensureMatrixUser).not.toHaveBeenCalled();
  });

  it("creates one encrypted room idempotently per active group", async () => {
    const { store } = createMemoryStore();
    const synapse = {
      configuredServerName: "localhost",
      ensureMatrixUser: vi.fn(async () => undefined),
      createMatrixDeviceSession: vi.fn(async ({ matrixUserId, matrixDeviceId }: { matrixUserId: string; matrixDeviceId: string }) => ({
        matrixUserId,
        matrixDeviceId,
        accessToken: "owner-room-token",
      })),
      createEncryptedGroupRoom: vi.fn(async () => ({ roomId: "!group1:localhost" })),
    };

    const owner = await provisionGroupDeviceIdentity(store, synapse, {
      groupId: "g1",
      userId: "u1",
      deviceId: "dev-1",
      encryptionKey: key,
      encryptionKeyId: "v1",
    });

    const first = await ensureGroupEncryptedRoom(store, synapse, {
      groupId: "g1",
      creatorEncryptedAccessToken: owner.deviceIdentity.encryptedAccessToken!,
      encryptionKey: key,
      encryptionKeyId: "v1",
    });
    const second = await ensureGroupEncryptedRoom(store, synapse, {
      groupId: "g1",
      creatorEncryptedAccessToken: owner.deviceIdentity.encryptedAccessToken!,
      encryptionKey: key,
      encryptionKeyId: "v1",
    });

    expect(first).toEqual({ matrixRoomId: "!group1:localhost", created: true });
    expect(second).toEqual({ matrixRoomId: "!group1:localhost", created: false });
    expect(synapse.createEncryptedGroupRoom).toHaveBeenCalledTimes(1);
    expect(synapse.createEncryptedGroupRoom).toHaveBeenCalledWith({ accessToken: "owner-room-token", name: undefined });
  });
});
