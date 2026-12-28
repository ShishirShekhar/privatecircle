import { and, eq, isNull } from "drizzle-orm";
import type { getDb } from "@/lib/db";
import { devices, groupDeviceIdentities, groupMemberIdentities, groupMemberships, groups } from "@/lib/db/schema";
import { assertMatrixTokenEncryptionKey, decryptMatrixAccessToken, encryptMatrixAccessToken } from "@/lib/matrix-token-crypto";
import { buildMatrixUserId, normalizeMatrixDeviceId, type SynapseAdminClient } from "@/lib/synapse-admin";

export type MemberIdentityRecord = {
  id: string;
  groupId: string;
  userId: string;
  matrixUserId: string;
  status: string;
  revokedAt: Date | null;
};

export type DeviceIdentityRecord = {
  id: string;
  identityId: string;
  deviceId: string;
  matrixDeviceId: string;
  encryptedAccessToken: string | null;
  status: string;
  revokedAt: Date | null;
};

export type ProvisioningStore = {
  isActiveMember(groupId: string, userId: string): Promise<boolean>;
  getActiveDevice(userId: string, deviceId: string): Promise<{ id: string; platformDeviceId: string } | null>;
  findMemberIdentity(groupId: string, userId: string): Promise<MemberIdentityRecord | null>;
  insertPendingMemberIdentity(groupId: string, userId: string, matrixUserId: string): Promise<MemberIdentityRecord>;
  markMemberIdentityProvisioned(id: string, provisionedAt: Date): Promise<void>;
  findDeviceIdentity(identityId: string, deviceId: string): Promise<DeviceIdentityRecord | null>;
  insertPendingDeviceIdentity(identityId: string, deviceId: string, matrixDeviceId: string): Promise<DeviceIdentityRecord>;
  markDeviceIdentityProvisioned(id: string, encryptedAccessToken: string, provisionedAt: Date): Promise<void>;
  getGroupRoom(groupId: string): Promise<{ name: string; matrixRoomId: string | null; status: string } | null>;
  setGroupRoomIfMissing(groupId: string, matrixRoomId: string): Promise<string>;
};

export function createDrizzleProvisioningStore(db: ReturnType<typeof getDb>): ProvisioningStore {
  return {
    async isActiveMember(groupId, userId) {
      const [row] = await db
        .select({ id: groupMemberships.id })
        .from(groupMemberships)
        .innerJoin(groups, eq(groups.id, groupMemberships.groupId))
        .where(
          and(
            eq(groupMemberships.groupId, groupId),
            eq(groupMemberships.userId, userId),
            eq(groupMemberships.status, "active"),
            eq(groups.status, "active"),
          ),
        )
        .limit(1);
      return Boolean(row);
    },

    async getActiveDevice(userId, deviceId) {
      const [row] = await db
        .select({ id: devices.id, platformDeviceId: devices.platformDeviceId })
        .from(devices)
        .where(and(eq(devices.id, deviceId), eq(devices.userId, userId), isNull(devices.revokedAt)))
        .limit(1);
      return row ?? null;
    },

    async findMemberIdentity(groupId, userId) {
      const [row] = await db
        .select({
          id: groupMemberIdentities.id,
          groupId: groupMemberIdentities.groupId,
          userId: groupMemberIdentities.userId,
          matrixUserId: groupMemberIdentities.matrixUserId,
          status: groupMemberIdentities.status,
          revokedAt: groupMemberIdentities.revokedAt,
        })
        .from(groupMemberIdentities)
        .where(and(eq(groupMemberIdentities.groupId, groupId), eq(groupMemberIdentities.userId, userId)))
        .limit(1);
      return row ?? null;
    },

    async insertPendingMemberIdentity(groupId, userId, matrixUserId) {
      await db
        .insert(groupMemberIdentities)
        .values({ groupId, userId, matrixUserId, status: "pending" })
        .onConflictDoNothing({ target: [groupMemberIdentities.groupId, groupMemberIdentities.userId] });
      const row = await this.findMemberIdentity(groupId, userId);
      if (!row) throw new Error("Could not load group member Matrix identity after insert.");
      return row;
    },

    async markMemberIdentityProvisioned(id, provisionedAt) {
      await db
        .update(groupMemberIdentities)
        .set({ status: "provisioned", provisionedAt })
        .where(and(eq(groupMemberIdentities.id, id), isNull(groupMemberIdentities.revokedAt)));
    },

    async findDeviceIdentity(identityId, deviceId) {
      const [row] = await db
        .select({
          id: groupDeviceIdentities.id,
          identityId: groupDeviceIdentities.identityId,
          deviceId: groupDeviceIdentities.deviceId,
          matrixDeviceId: groupDeviceIdentities.matrixDeviceId,
          encryptedAccessToken: groupDeviceIdentities.encryptedAccessToken,
          status: groupDeviceIdentities.status,
          revokedAt: groupDeviceIdentities.revokedAt,
        })
        .from(groupDeviceIdentities)
        .where(and(eq(groupDeviceIdentities.identityId, identityId), eq(groupDeviceIdentities.deviceId, deviceId)))
        .limit(1);
      return row ?? null;
    },

    async insertPendingDeviceIdentity(identityId, deviceId, matrixDeviceId) {
      await db
        .insert(groupDeviceIdentities)
        .values({ identityId, deviceId, matrixDeviceId, status: "pending" })
        .onConflictDoNothing({ target: [groupDeviceIdentities.identityId, groupDeviceIdentities.deviceId] });
      const row = await this.findDeviceIdentity(identityId, deviceId);
      if (!row) throw new Error("Could not load group device Matrix identity after insert.");
      return row;
    },

    async markDeviceIdentityProvisioned(id, encryptedAccessToken, provisionedAt) {
      await db
        .update(groupDeviceIdentities)
        .set({ encryptedAccessToken, status: "provisioned", provisionedAt })
        .where(and(eq(groupDeviceIdentities.id, id), isNull(groupDeviceIdentities.revokedAt)));
    },

    async getGroupRoom(groupId) {
      const [row] = await db
        .select({ name: groups.name, matrixRoomId: groups.matrixRoomId, status: groups.status })
        .from(groups)
        .where(eq(groups.id, groupId))
        .limit(1);
      return row ?? null;
    },

    async setGroupRoomIfMissing(groupId, matrixRoomId) {
      await db
        .update(groups)
        .set({ matrixRoomId })
        .where(and(eq(groups.id, groupId), isNull(groups.matrixRoomId)));
      const [row] = await db
        .select({ matrixRoomId: groups.matrixRoomId })
        .from(groups)
        .where(eq(groups.id, groupId))
        .limit(1);
      if (!row?.matrixRoomId) throw new Error("Group Matrix room ID was not persisted.");
      return row.matrixRoomId;
    },
  };
}

/**
 * Ensures one opaque Matrix user exists in Synapse for an active group membership.
 * Never reactivates a revoked identity.
 */
export async function ensureGroupMemberIdentity(
  store: ProvisioningStore,
  synapse: Pick<SynapseAdminClient, "ensureMatrixUser" | "configuredServerName">,
  input: { groupId: string; userId: string },
): Promise<MemberIdentityRecord> {
  if (!(await store.isActiveMember(input.groupId, input.userId))) {
    throw new Error("Cannot provision a Matrix identity for an inactive group member.");
  }

  let record = await store.findMemberIdentity(input.groupId, input.userId);
  if (!record) {
    record = await store.insertPendingMemberIdentity(
      input.groupId,
      input.userId,
      buildMatrixUserId(synapse.configuredServerName),
    );
  }

  if (record.revokedAt) {
    throw new Error("Group member Matrix identity has been revoked.");
  }

  if (record.status !== "provisioned") {
    await synapse.ensureMatrixUser({ matrixUserId: record.matrixUserId });
    await store.markMemberIdentityProvisioned(record.id, new Date());
    record = { ...record, status: "provisioned" };
  }

  return record;
}

/**
 * Ensures one distinct Matrix device and encrypted access token exists for a browser device
 * within a group membership. Returns idempotently when already provisioned.
 */
export async function provisionGroupDeviceIdentity(
  store: ProvisioningStore,
  synapse: Pick<SynapseAdminClient, "ensureMatrixUser" | "createMatrixDeviceSession" | "configuredServerName">,
  input: {
    groupId: string;
    userId: string;
    deviceId: string;
    encryptionKey: string;
    encryptionKeyId: string;
  },
): Promise<{ memberIdentity: MemberIdentityRecord; deviceIdentity: DeviceIdentityRecord }> {
  assertMatrixTokenEncryptionKey(input.encryptionKey);

  const activeDevice = await store.getActiveDevice(input.userId, input.deviceId);
  if (!activeDevice) {
    throw new Error("Cannot provision a Matrix device for a missing or revoked browser device.");
  }

  const memberIdentity = await ensureGroupMemberIdentity(store, synapse, {
    groupId: input.groupId,
    userId: input.userId,
  });

  const desiredMatrixDeviceId = normalizeMatrixDeviceId(activeDevice.platformDeviceId);
  let deviceIdentity = await store.findDeviceIdentity(memberIdentity.id, input.deviceId);
  if (!deviceIdentity) {
    deviceIdentity = await store.insertPendingDeviceIdentity(memberIdentity.id, input.deviceId, desiredMatrixDeviceId);
  }

  if (deviceIdentity.revokedAt) {
    throw new Error("Group device Matrix identity has been revoked.");
  }

  if (deviceIdentity.status === "provisioned" && deviceIdentity.encryptedAccessToken) {
    return { memberIdentity, deviceIdentity };
  }

  const session = await synapse.createMatrixDeviceSession({
    matrixUserId: memberIdentity.matrixUserId,
    matrixDeviceId: deviceIdentity.matrixDeviceId,
  });
  const encryptedAccessToken = encryptMatrixAccessToken(
    session.accessToken,
    input.encryptionKey,
    input.encryptionKeyId,
  );
  await store.markDeviceIdentityProvisioned(deviceIdentity.id, encryptedAccessToken, new Date());

  return {
    memberIdentity,
    deviceIdentity: {
      ...deviceIdentity,
      encryptedAccessToken,
      status: "provisioned",
    },
  };
}

/**
 * Ensures the group has one stable private Megolm-encrypted room created by the creator's
 * Matrix device identity (never by a server admin bot).
 */
export async function ensureGroupEncryptedRoom(
  store: ProvisioningStore,
  synapse: Pick<SynapseAdminClient, "createEncryptedGroupRoom">,
  input: {
    groupId: string;
    creatorEncryptedAccessToken: string;
    encryptionKey: string;
    encryptionKeyId: string;
    includeGroupName?: boolean;
  },
): Promise<{ matrixRoomId: string; created: boolean }> {
  const group = await store.getGroupRoom(input.groupId);
  if (!group || group.status !== "active") {
    throw new Error("Cannot provision a Matrix room for an inactive or missing group.");
  }
  if (group.matrixRoomId) {
    return { matrixRoomId: group.matrixRoomId, created: false };
  }

  const accessToken = decryptMatrixAccessToken(
    input.creatorEncryptedAccessToken,
    input.encryptionKey,
    input.encryptionKeyId,
  );
  const { roomId } = await synapse.createEncryptedGroupRoom({
    accessToken,
    name: input.includeGroupName ? group.name : undefined,
  });
  const storedRoomId = await store.setGroupRoomIfMissing(input.groupId, roomId);
  return { matrixRoomId: storedRoomId, created: storedRoomId === roomId };
}

/**
 * Invites and joins a member's group Matrix identity to the group's room using an active
 * owner/inviter encrypted token so no server admin bot joins the encrypted room.
 */
export async function syncMemberIntoGroupRoom(
  synapse: Pick<SynapseAdminClient, "inviteAndJoinRoom">,
  input: {
    roomId: string;
    inviterEncryptedAccessToken: string;
    inviteeEncryptedAccessToken: string;
    inviteeMatrixUserId: string;
    encryptionKey: string;
    encryptionKeyId: string;
  },
): Promise<void> {
  const inviterAccessToken = decryptMatrixAccessToken(
    input.inviterEncryptedAccessToken,
    input.encryptionKey,
    input.encryptionKeyId,
  );
  const inviteeAccessToken = decryptMatrixAccessToken(
    input.inviteeEncryptedAccessToken,
    input.encryptionKey,
    input.encryptionKeyId,
  );
  await synapse.inviteAndJoinRoom({
    inviterAccessToken,
    inviteeAccessToken,
    roomId: input.roomId,
    inviteeMatrixUserId: input.inviteeMatrixUserId,
  });
}
