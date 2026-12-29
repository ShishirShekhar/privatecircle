import { and, desc, eq, gt, isNull, lte } from "drizzle-orm";
import { cookies } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { GroupMembersPanel } from "@/components/group-members-panel";
import { GroupSetupPanel } from "@/components/group-setup-panel";
import { getDb } from "@/lib/db";
import { dailyCredentials, deviceGroupGrants, emailDeliveries, groupDeviceIdentities, groupMemberIdentities, groupMemberships, groups, invitations, notificationPreferences, users } from "@/lib/db/schema";
import { DEVICE_COOKIE_NAME, deriveDeviceStatus, deriveGroupGateStatus, getCurrentDevice } from "@/lib/device-auth";
import { env } from "@/lib/env";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function GroupPage({ params }: { params: Promise<{ groupId: string }> }) {
  const session = await getSession();
  if (!session) redirect("/");
  const { groupId } = await params;
  if (!z.string().uuid().safeParse(groupId).success) notFound();
  const db = getDb();
  const [row] = await db.select({ group: groups, role: groupMemberships.role, status: groupMemberships.status })
    .from(groupMemberships).innerJoin(groups, eq(groups.id, groupMemberships.groupId))
    .where(and(eq(groups.id, groupId), eq(groupMemberships.userId, session.userId))).limit(1);
  if (!row) notFound();

  const jar = await cookies();
  const device = await getCurrentDevice(db, session.userId, jar.get(DEVICE_COOKIE_NAME)?.value);
  const deviceStatus = device ? deriveDeviceStatus(device) : "unregistered";

  let identityReady = false;
  if (device) {
    const [identity] = await db
      .select({ id: groupDeviceIdentities.id, encryptedAccessToken: groupDeviceIdentities.encryptedAccessToken })
      .from(groupDeviceIdentities)
      .innerJoin(groupMemberIdentities, eq(groupMemberIdentities.id, groupDeviceIdentities.identityId))
      .where(
        and(
          eq(groupMemberIdentities.groupId, groupId),
          eq(groupMemberIdentities.userId, session.userId),
          eq(groupMemberIdentities.status, "provisioned"),
          isNull(groupMemberIdentities.revokedAt),
          eq(groupDeviceIdentities.deviceId, device.id),
          eq(groupDeviceIdentities.status, "provisioned"),
          isNull(groupDeviceIdentities.revokedAt),
        ),
      )
      .limit(1);
    identityReady = Boolean(identity?.encryptedAccessToken);
  }

  const now = new Date();
  const [credential] = await db
    .select({ id: dailyCredentials.id, localDate: dailyCredentials.localDate, validUntil: dailyCredentials.validUntil })
    .from(dailyCredentials)
    .where(and(eq(dailyCredentials.groupId, groupId), lte(dailyCredentials.validFrom, now), gt(dailyCredentials.validUntil, now)))
    .limit(1);

  let hasActiveGrant = false;
  let hasExpiredGrantForCurrent = false;
  if (device && credential) {
    const [grant] = await db
      .select({ validUntil: deviceGroupGrants.validUntil, revokedAt: deviceGroupGrants.revokedAt })
      .from(deviceGroupGrants)
      .where(and(eq(deviceGroupGrants.deviceId, device.id), eq(deviceGroupGrants.groupId, groupId), eq(deviceGroupGrants.credentialId, credential.id)))
      .orderBy(desc(deviceGroupGrants.validUntil))
      .limit(1);
    if (grant && !grant.revokedAt && grant.validUntil > now) hasActiveGrant = true;
    else if (grant && (grant.revokedAt || grant.validUntil <= now)) hasExpiredGrantForCurrent = true;
  }

  const roomReady = Boolean(row.group.matrixRoomId);
  const dailyCodeReady = Boolean(credential);
  const [latestMail] = await db
    .select({ status: emailDeliveries.status })
    .from(emailDeliveries)
    .where(and(eq(emailDeliveries.groupId, groupId), eq(emailDeliveries.kind, "daily_group_code"), eq(emailDeliveries.recipientUserId, session.userId)))
    .orderBy(desc(emailDeliveries.createdAt))
    .limit(1);
  const [notifPref] = await db
    .select({ browserNotificationsEnabled: notificationPreferences.browserNotificationsEnabled })
    .from(notificationPreferences)
    .where(eq(notificationPreferences.userId, session.userId))
    .limit(1);
  const accessStatus = deriveGroupGateStatus({
    deviceStatus,
    identityReady,
    roomReady,
    dailyCodeReady,
    hasActiveGrant,
    hasExpiredGrantForCurrent,
  });

  const memberRows = await db
    .select({
      userId: users.id,
      displayName: users.displayName,
      role: groupMemberships.role,
      historyAccess: groupMemberships.historyAccess,
      joinedAt: groupMemberships.joinedAt,
    })
    .from(groupMemberships)
    .innerJoin(users, eq(users.id, groupMemberships.userId))
    .where(and(eq(groupMemberships.groupId, groupId), eq(groupMemberships.status, "active")));

  const isOwner = row.role === "owner";

  if (row.group.status !== "active") {
    return (
      <main className="form-page">
        <Link href="/dashboard" className="back-link">← Back to circles</Link>
        <span className="eyebrow">Private group · {row.group.status === "deletion_pending" ? "pending deletion" : "deleted"}</span>
        <h1>{row.group.name}</h1>
        <section className="security-note" style={{ margin: "20px 0" }}>
          {row.group.status === "deletion_pending" ? (
            <>
              <strong>Access to this group is locked.</strong>
              <br />
              {row.group.restoreUntil
                ? `Scheduled for permanent deletion after ${row.group.restoreUntil.toLocaleString()}.`
                : "This group is inside its deletion recovery window."}
            </>
          ) : (
            <strong>This group has been permanently deleted.</strong>
          )}
        </section>
        {isOwner && row.group.status === "deletion_pending" && (
          <Link className="button" href={`/groups/${groupId}/settings`}>
            Open settings to restore
          </Link>
        )}
      </main>
    );
  }

  const pendingInvites = isOwner
    ? await db
        .select({
          id: invitations.id,
          email: invitations.emailNormalized,
          historyAccess: invitations.historyAccess,
          expiresAt: invitations.expiresAt,
        })
        .from(invitations)
        .where(and(eq(invitations.groupId, groupId), isNull(invitations.acceptedAt), isNull(invitations.revokedAt)))
    : [];

  return <main className="form-page"><div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 45 }}><Link href="/dashboard" className="back-link" style={{ marginBottom: 0 }}>← Back to circles</Link>{isOwner && <Link href={`/groups/${groupId}/settings`} className="text-button" style={{ fontSize: 13 }}>Group settings →</Link>}</div><span className="eyebrow">Private group · {row.role}</span><h1>{row.group.name}</h1><p className="form-intro" style={{ marginBottom: 24 }}>{row.group.description || "A private group conversation"}</p>
    {row.group.warningSentAt && (
      <section className="security-note" style={{ margin: "0 0 18px" }}>
        <strong>Inactivity warning:</strong> No messages have been sent for 30+ days.{" "}
        {row.group.scheduledDeletionAt
          ? `Access will be locked on ${row.group.scheduledDeletionAt.toLocaleDateString()} unless a message is sent.`
          : "Send a message to reset the inactivity timer."}
      </section>
    )}
    <GroupSetupPanel
      groupId={groupId}
      groupName={row.group.name}
      browserNotificationsEnabled={notifPref?.browserNotificationsEnabled ?? false}
      role={row.role}
      gatewayOrigin={env.GATEWAY_PUBLIC_ORIGIN}
      deviceStatus={deviceStatus}
      identityReady={identityReady}
      roomReady={roomReady}
      dailyCodeReady={dailyCodeReady}
      emailConfigured={Boolean(env.RESEND_API_KEY)}
      latestEmailStatus={latestMail?.status ?? null}
      accessStatus={accessStatus}
      localDate={credential?.localDate ?? null}
      validUntil={credential?.validUntil.toISOString() ?? null}
    />
    <section className="feature" style={{ marginTop: 20 }}>
      <h2>Group details</h2>
      <p>Timezone: {row.group.timezone}</p>
      <p>This browser device: {deviceStatus === "verified" ? "Verified" : deviceStatus === "pending_verification" ? "Pending verification" : "Not registered"}</p>
      <p>Matrix identity: {identityReady ? "Provisioned" : "Not provisioned yet"}</p>
      <p>Encrypted room: {roomReady ? "Initialized" : "Pending owner setup"}</p>
      <p>Daily password: {credential ? `Active for ${credential.localDate} (expires ${credential.validUntil.toLocaleString()})` : "Not ready yet"}</p>
      <p>Code email delivery: {latestMail ? (latestMail.status === "sent" ? "Sent" : `${latestMail.status} (${env.RESEND_API_KEY ? "awaiting retry" : "no RESEND_API_KEY configured"})`) : "None queued yet"}</p>
    </section>
    <GroupMembersPanel
      groupId={groupId}
      currentUserId={session.userId}
      isOwner={isOwner}
      emailConfigured={Boolean(env.RESEND_API_KEY)}
      initialMembers={memberRows.map((m) => ({
        userId: m.userId,
        displayName: m.displayName,
        role: m.role,
        historyAccess: isOwner || m.userId === session.userId ? m.historyAccess : null,
        joinedAt: m.joinedAt.toISOString(),
      }))}
      initialInvitations={pendingInvites.map((inv) => ({
        id: inv.id,
        email: inv.email,
        historyAccess: inv.historyAccess,
        expiresAt: inv.expiresAt.toISOString(),
      }))}
    />
  </main>;
}
