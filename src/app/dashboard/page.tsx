import { desc, eq } from "drizzle-orm";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getDb } from "@/lib/db";
import { groupMemberships, groups } from "@/lib/db/schema";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const session = await getSession();
  if (!session) redirect("/");
  const memberships = await getDb().select({ id: groups.id, name: groups.name, description: groups.description, timezone: groups.timezone, role: groupMemberships.role, status: groups.status, lastMessageAt: groups.lastMessageAt })
    .from(groupMemberships).innerJoin(groups, eq(groups.id, groupMemberships.groupId))
    .where(eq(groupMemberships.userId, session.userId)).orderBy(desc(groups.lastMessageAt));
  return <main className="dashboard-page">
    <header className="dashboard-nav"><Link className="brand" href="/"><span className="brand-mark">PC</span>privatecircle</Link><div className="profile"><span className="profile-avatar">{session.email[0]?.toUpperCase()}</span><span>{session.email}</span><form action="/auth/logout" method="post"><button className="text-button">Sign out</button></form></div></header>
    <section className="dashboard-main">
      <div className="dashboard-heading"><div><span className="eyebrow">Your private spaces</span><h1>Good to see you.</h1><p>Choose a circle or make a new one for your people.</p></div><Link className="button" href="/groups/new">＋ Create group</Link></div>
      <div className="status-callout"><span className="status-dot"/> Daily access is checked separately on each device. Set up device encryption before opening a conversation.</div>
      {memberships.length ? <div className="group-grid">{memberships.map((group) => <Link className="group-tile" href={`/groups/${group.id}`} key={group.id}><span className="group-avatar">✳</span><div className="group-tile-title">{group.name}</div><div className="group-tile-copy">{group.description || "A private group conversation"}</div><div className="group-tile-meta"><span>{group.role}</span><span>{group.timezone}</span></div></Link>)}</div> : <div className="empty-state"><div className="empty-symbol">◌</div><h2>Your circles will show up here</h2><p>Create a group, or open an invitation from someone you know.</p><Link className="button" href="/groups/new">Create your first group</Link></div>}
    </section>
  </main>;
}
