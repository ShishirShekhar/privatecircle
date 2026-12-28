import { and, eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { getDb } from "@/lib/db";
import { groupMemberships, groups } from "@/lib/db/schema";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function GroupPage({ params }: { params: Promise<{ groupId: string }> }) {
  const session = await getSession();
  if (!session) redirect("/");
  const { groupId } = await params;
  const [row] = await getDb().select({ group: groups, role: groupMemberships.role, status: groupMemberships.status })
    .from(groupMemberships).innerJoin(groups, eq(groups.id, groupMemberships.groupId))
    .where(and(eq(groups.id, groupId), eq(groupMemberships.userId, session.userId))).limit(1);
  if (!row) notFound();
  return <main className="form-page"><a href="/dashboard" className="back-link">← Back to circles</a><span className="eyebrow">Private group · {row.role}</span><h1>{row.group.name}</h1><p className="form-intro">{row.group.description || "A private group conversation"}</p>
    <section className="status-callout"><strong>Encryption setup is not complete.</strong><br />This group has been created, but chat access will stay closed until the Matrix room and device authorization checks are configured and verified.</section>
    <section className="feature"><h2>Group details</h2><p>Timezone: {row.group.timezone}</p><p>Members: managed by the owner</p><p>Daily password: setup pending</p></section>
  </main>;
}
