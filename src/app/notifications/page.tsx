import { desc, eq, inArray, or } from "drizzle-orm";
import Link from "next/link";
import { redirect } from "next/navigation";
import { formatNotificationSummary } from "@/lib/account";
import { getDb } from "@/lib/db";
import { auditEvents, groupMemberships, groups } from "@/lib/db/schema";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function NotificationsPage() {
  const session = await getSession();
  if (!session) redirect("/");

  const db = getDb();
  const memberGroups = await db
    .select({ groupId: groupMemberships.groupId, name: groups.name })
    .from(groupMemberships)
    .innerJoin(groups, eq(groups.id, groupMemberships.groupId))
    .where(eq(groupMemberships.userId, session.userId));

  const groupNames = new Map(memberGroups.map((g) => [g.groupId, g.name]));
  const groupIds = memberGroups.map((g) => g.groupId);

  const events = await db
    .select({
      id: auditEvents.id,
      action: auditEvents.action,
      groupId: auditEvents.groupId,
      occurredAt: auditEvents.occurredAt,
    })
    .from(auditEvents)
    .where(
      groupIds.length > 0
        ? or(eq(auditEvents.actorUserId, session.userId), inArray(auditEvents.groupId, groupIds))
        : eq(auditEvents.actorUserId, session.userId),
    )
    .orderBy(desc(auditEvents.occurredAt))
    .limit(50);

  return (
    <main className="form-page" style={{ width: "min(740px, 90vw)" }}>
      <Link href="/dashboard" className="back-link">← Back to circles</Link>
      <span className="eyebrow">Activity &amp; alerts</span>
      <h1>Notifications</h1>
      <p className="form-intro" style={{ marginBottom: 24 }}>
        Security, membership, and lifecycle alerts only — message bodies and daily codes are never shown here.
      </p>
      {events.length === 0 ? (
        <section className="empty-state" style={{ marginTop: 12 }}>
          <div className="empty-symbol">◌</div>
          <h2>No alerts yet</h2>
          <p>Device verification, invitation, and group lifecycle events will appear here.</p>
        </section>
      ) : (
        <div style={{ display: "grid", gap: 10 }}>
          {events.map((event) => (
            <section className="feature" key={event.id} style={{ padding: 16 }}>
              <div style={{ fontSize: 14, fontWeight: 600 }}>
                {formatNotificationSummary(event.action, event.groupId ? groupNames.get(event.groupId) : null)}
              </div>
              <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 4 }}>
                {event.occurredAt.toLocaleString()}
              </div>
            </section>
          ))}
        </div>
      )}
    </main>
  );
}
