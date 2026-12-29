import { and, eq, inArray, sql } from "drizzle-orm";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AccountSettingsForm } from "@/components/account-settings-form";
import { getDb } from "@/lib/db";
import { groups, notificationPreferences, users } from "@/lib/db/schema";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const session = await getSession();
  if (!session) redirect("/");

  const db = getDb();
  const [user] = await db
    .select({ email: users.email, displayName: users.displayName, status: users.status })
    .from(users)
    .where(eq(users.id, session.userId))
    .limit(1);
  if (!user || user.status !== "active") redirect("/");

  const [prefs] = await db
    .select({ browserNotificationsEnabled: notificationPreferences.browserNotificationsEnabled })
    .from(notificationPreferences)
    .where(eq(notificationPreferences.userId, session.userId))
    .limit(1);

  const [ownedCountRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(groups)
    .where(and(eq(groups.ownerUserId, session.userId), inArray(groups.status, ["active", "deletion_pending"])));

  return (
    <main className="form-page">
      <Link href="/dashboard" className="back-link">← Back to circles</Link>
      <span className="eyebrow">Account settings</span>
      <h1>Your profile</h1>
      <p className="form-intro" style={{ marginBottom: 24 }}>
        Manage your display name, content-free browser notifications, and account deletion.
      </p>
      <AccountSettingsForm
        email={user.email}
        initialDisplayName={user.displayName}
        initialNotificationsEnabled={prefs?.browserNotificationsEnabled ?? false}
        ownedBlockingGroupCount={ownedCountRow?.count ?? 0}
      />
    </main>
  );
}
