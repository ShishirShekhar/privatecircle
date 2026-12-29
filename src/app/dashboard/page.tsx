import { desc, eq } from "drizzle-orm";
import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getDb } from "@/lib/db";
import { groupMemberships, groups } from "@/lib/db/schema";
import { DEVICE_COOKIE_NAME, deriveDeviceStatus, getCurrentDevice } from "@/lib/device-auth";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const session = await getSession();
  if (!session) redirect("/");
  const db = getDb();
  const jar = await cookies();
  const currentDevice = await getCurrentDevice(db, session.userId, jar.get(DEVICE_COOKIE_NAME)?.value);
  const deviceStatus = currentDevice ? deriveDeviceStatus(currentDevice) : "unregistered";
  const memberships = await db.select({ id: groups.id, name: groups.name, description: groups.description, timezone: groups.timezone, role: groupMemberships.role, status: groups.status, warningSentAt: groups.warningSentAt, lastMessageAt: groups.lastMessageAt })
    .from(groupMemberships).innerJoin(groups, eq(groups.id, groupMemberships.groupId))
    .where(eq(groupMemberships.userId, session.userId)).orderBy(desc(groups.lastMessageAt));
  return <main className="dashboard-page">
    <header className="dashboard-nav"><Link className="brand" href="/"><span className="brand-mark">PC</span>privatecircle</Link><div className="profile"><Link className="text-button" href="/devices">Devices</Link><Link className="text-button" href="/notifications">Alerts</Link><Link className="text-button" href="/settings">Settings</Link><Link className="text-button" href="/security">Security</Link><span className="profile-avatar">{session.email[0]?.toUpperCase()}</span><span>{session.email}</span><form action="/auth/logout" method="post"><button className="text-button">Sign out</button></form></div></header>
    <section className="dashboard-main">
      <div className="dashboard-heading"><div><span className="eyebrow">Your private spaces</span><h1>Good to see you.</h1><p>Choose a circle or make a new one for your people.</p></div><Link className="button" href="/groups/new">＋ Create group</Link></div>
      <div className="status-callout" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <span>
          <span className="status-dot" style={{ background: deviceStatus === "verified" ? "#33a46e" : "#d9a94b" }} />
          {deviceStatus === "verified"
            ? "This browser device is verified. Daily access is still checked separately inside each group."
            : deviceStatus === "pending_verification"
              ? "This browser device is pending verification. Approve it before opening a group."
              : "Daily access is checked separately on each device. Register and verify this browser before opening a conversation."}
        </span>
        <Link className="text-button" href="/devices">{deviceStatus === "verified" ? "Manage devices →" : "Set up device →"}</Link>
      </div>
      {memberships.length ? <div className="group-grid">{memberships.map((group) => <Link className="group-tile" href={`/groups/${group.id}`} key={group.id}><span className="group-avatar">✳</span><div className="group-tile-title">{group.name}</div><div className="group-tile-copy">{group.status === "deletion_pending" ? "Access locked · inside 14-day restore window" : group.status === "deleted" ? "Deleted group" : group.warningSentAt ? "Inactive 30+ days · send a message to keep active" : group.description || "A private group conversation"}</div><div className="group-tile-meta"><span>{group.role}</span><span>{group.status === "active" ? (group.warningSentAt ? "Warning" : group.timezone) : group.status.replaceAll("_", " ")}</span></div></Link>)}</div> : <div className="empty-state"><div className="empty-symbol">◌</div><h2>Your circles will show up here</h2><p>Create a group, or open an invitation from someone you know.</p><Link className="button" href="/groups/new">Create your first group</Link></div>}
    </section>
  </main>;
}
