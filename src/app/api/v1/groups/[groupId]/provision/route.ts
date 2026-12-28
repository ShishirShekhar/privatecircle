import { and, eq, isNull } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { groupDeviceIdentities, groupMemberIdentities, groupMemberships, groups } from "@/lib/db/schema";
import { DEVICE_COOKIE_NAME, getCurrentDevice } from "@/lib/device-auth";
import { env } from "@/lib/env";
import { hasSameOrigin } from "@/lib/http";
import {
  createDrizzleProvisioningStore,
  ensureGroupEncryptedRoom,
  provisionGroupDeviceIdentity,
  syncMemberIntoGroupRoom,
} from "@/lib/matrix-provisioning";
import { getSession } from "@/lib/session";
import { SynapseAdminClient, SynapseRequestError } from "@/lib/synapse-admin";

const uuidSchema = z.string().uuid();

export async function POST(request: NextRequest, context: { params: Promise<{ groupId: string }> }) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: "Request origin was not accepted." }, { status: 403 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const { groupId } = await context.params;
  if (!uuidSchema.safeParse(groupId).success) {
    return NextResponse.json({ error: "Invalid group identifier." }, { status: 400 });
  }

  if (!env.SYNAPSE_INTERNAL_URL || !env.SYNAPSE_ADMIN_TOKEN || !env.MATRIX_TOKEN_ENCRYPTION_KEY) {
    return NextResponse.json({ error: "Matrix homeserver provisioning is not configured." }, { status: 503 });
  }

  const db = getDb();
  const device = await getCurrentDevice(db, session.userId, request.cookies.get(DEVICE_COOKIE_NAME)?.value);
  if (!device) return NextResponse.json({ error: "Register this browser device first." }, { status: 403 });
  if (!device.verifiedAt) return NextResponse.json({ error: "Verify this browser device before setting up group encryption." }, { status: 403 });

  const [membership] = await db
    .select({ role: groupMemberships.role, status: groupMemberships.status, groupStatus: groups.status, matrixRoomId: groups.matrixRoomId })
    .from(groupMemberships)
    .innerJoin(groups, eq(groups.id, groupMemberships.groupId))
    .where(and(eq(groupMemberships.groupId, groupId), eq(groupMemberships.userId, session.userId)))
    .limit(1);

  if (!membership || membership.status !== "active" || membership.groupStatus !== "active") {
    return NextResponse.json({ error: "You are not an active member of this group." }, { status: 403 });
  }

  const store = createDrizzleProvisioningStore(db);
  const synapse = new SynapseAdminClient({
    baseUrl: env.SYNAPSE_INTERNAL_URL,
    serverName: env.SYNAPSE_SERVER_NAME,
    adminToken: env.SYNAPSE_ADMIN_TOKEN,
  });

  try {
    const provisioned = await provisionGroupDeviceIdentity(store, synapse, {
      groupId,
      userId: session.userId,
      deviceId: device.id,
      encryptionKey: env.MATRIX_TOKEN_ENCRYPTION_KEY,
      encryptionKeyId: env.MATRIX_TOKEN_ENCRYPTION_KEY_ID,
    });

    let matrixRoomId = membership.matrixRoomId;
    let roomJoined = membership.role === "owner" && Boolean(matrixRoomId);
    if (!matrixRoomId && membership.role === "owner" && provisioned.deviceIdentity.encryptedAccessToken) {
      const room = await ensureGroupEncryptedRoom(store, synapse, {
        groupId,
        creatorEncryptedAccessToken: provisioned.deviceIdentity.encryptedAccessToken,
        encryptionKey: env.MATRIX_TOKEN_ENCRYPTION_KEY,
        encryptionKeyId: env.MATRIX_TOKEN_ENCRYPTION_KEY_ID,
      });
      matrixRoomId = room.matrixRoomId;
      roomJoined = true;
    } else if (matrixRoomId && membership.role !== "owner" && provisioned.deviceIdentity.encryptedAccessToken) {
      const [ownerTokenRow] = await db
        .select({ encryptedAccessToken: groupDeviceIdentities.encryptedAccessToken })
        .from(groupDeviceIdentities)
        .innerJoin(groupMemberIdentities, eq(groupMemberIdentities.id, groupDeviceIdentities.identityId))
        .innerJoin(
          groupMemberships,
          and(eq(groupMemberships.groupId, groupMemberIdentities.groupId), eq(groupMemberships.userId, groupMemberIdentities.userId)),
        )
        .where(
          and(
            eq(groupMemberIdentities.groupId, groupId),
            eq(groupMemberships.role, "owner"),
            eq(groupMemberships.status, "active"),
            eq(groupDeviceIdentities.status, "provisioned"),
            isNull(groupDeviceIdentities.revokedAt),
          ),
        )
        .limit(1);

      if (ownerTokenRow?.encryptedAccessToken) {
        try {
          await syncMemberIntoGroupRoom(synapse, {
            roomId: matrixRoomId,
            inviterEncryptedAccessToken: ownerTokenRow.encryptedAccessToken,
            inviteeEncryptedAccessToken: provisioned.deviceIdentity.encryptedAccessToken,
            inviteeMatrixUserId: provisioned.memberIdentity.matrixUserId,
            encryptionKey: env.MATRIX_TOKEN_ENCRYPTION_KEY,
            encryptionKeyId: env.MATRIX_TOKEN_ENCRYPTION_KEY_ID,
          });
          roomJoined = true;
        } catch (err) {
          if (err instanceof SynapseRequestError && err.errcode === "M_FORBIDDEN") {
            roomJoined = true; // already in room
          } else {
            throw err;
          }
        }
      }
    }

    return NextResponse.json(
      {
        memberIdentityReady: provisioned.memberIdentity.status === "provisioned",
        deviceIdentityReady: provisioned.deviceIdentity.status === "provisioned",
        roomReady: Boolean(matrixRoomId),
        roomJoined,
        matrixUserId: provisioned.memberIdentity.matrixUserId,
        matrixDeviceId: provisioned.deviceIdentity.matrixDeviceId,
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof SynapseRequestError) {
      const status = error.status === 429 ? 429 : 502;
      return NextResponse.json(
        { error: status === 429 ? "Homeserver is temporarily busy. Try again shortly." : "Could not reach Matrix homeserver." },
        { status, headers: error.retryAfterMs ? { "retry-after": String(Math.ceil(error.retryAfterMs / 1000)) } : undefined },
      );
    }
    return NextResponse.json({ error: error instanceof Error ? error.message : "Provisioning failed." }, { status: 400 });
  }
}
