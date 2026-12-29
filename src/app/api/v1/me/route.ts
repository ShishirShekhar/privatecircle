import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { devices, groups, notificationPreferences, users } from "@/lib/db/schema";
import { getSession } from "@/lib/session";

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const db = getDb();
  const [user] = await db
    .select({
      id: users.id,
      email: users.email,
      displayName: users.displayName,
      googleAvatarUrl: users.googleAvatarUrl,
      status: users.status,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(eq(users.id, session.userId))
    .limit(1);

  if (!user || user.status !== "active") {
    return NextResponse.json({ error: "Account not found." }, { status: 404 });
  }

  const [deviceCountRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(devices)
    .where(and(eq(devices.userId, session.userId), isNull(devices.revokedAt)));

  const [ownedCountRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(groups)
    .where(and(eq(groups.ownerUserId, session.userId), inArray(groups.status, ["active", "deletion_pending"])));

  const [prefs] = await db
    .select({ browserNotificationsEnabled: notificationPreferences.browserNotificationsEnabled })
    .from(notificationPreferences)
    .where(eq(notificationPreferences.userId, session.userId))
    .limit(1);

  return NextResponse.json(
    {
      user: {
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        avatarUrl: user.googleAvatarUrl,
        createdAt: user.createdAt.toISOString(),
      },
      activeDeviceCount: deviceCountRow?.count ?? 0,
      ownedBlockingGroupCount: ownedCountRow?.count ?? 0,
      browserNotificationsEnabled: prefs?.browserNotificationsEnabled ?? false,
    },
    { headers: { "cache-control": "no-store" } },
  );
}
