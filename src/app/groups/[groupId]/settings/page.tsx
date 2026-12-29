import { and, eq, ne } from "drizzle-orm";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { GroupSettingsForm } from "@/components/group-settings-form";
import { getDb } from "@/lib/db";
import { groupMemberships, groups, users } from "@/lib/db/schema";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function GroupSettingsPage({ params }: { params: Promise<{ groupId: string }> }) {
  const session = await getSession();
  if (!session) redirect("/");

  const { groupId } = await params;
  if (!z.string().uuid().safeParse(groupId).success) notFound();

  const db = getDb();
  const [row] = await db
    .select({
      group: groups,
      role: groupMemberships.role,
      membershipStatus: groupMemberships.status,
    })
    .from(groupMemberships)
    .innerJoin(groups, eq(groups.id, groupMemberships.groupId))
    .where(and(eq(groups.id, groupId), eq(groupMemberships.userId, session.userId)))
    .limit(1);

  if (!row || row.membershipStatus !== "active") notFound();

  if (row.role !== "owner") {
    return (
      <main className="form-page">
        <Link href={`/groups/${groupId}`} className="back-link">← Back to {row.group.name}</Link>
        <span className="eyebrow">Group settings</span>
        <h1>Owner access required</h1>
        <section className="status-callout">
          Only the group owner can change group settings, manage deletion, or restore the group.
        </section>
      </main>
    );
  }

  const candidates = await db
    .select({
      userId: users.id,
      displayName: users.displayName,
      role: groupMemberships.role,
    })
    .from(groupMemberships)
    .innerJoin(users, eq(users.id, groupMemberships.userId))
    .where(and(eq(groupMemberships.groupId, groupId), eq(groupMemberships.status, "active"), ne(groupMemberships.userId, session.userId)));

  const avatarKind = (["leaf", "sun", "moon", "spark"].includes(row.group.avatarKind)
    ? row.group.avatarKind
    : "leaf") as "leaf" | "sun" | "moon" | "spark";

  return (
    <main className="form-page">
      <Link href={`/groups/${groupId}`} className="back-link">← Back to {row.group.name}</Link>
      <span className="eyebrow">Group settings · owner</span>
      <h1>{row.group.name}</h1>
      <p className="form-intro" style={{ marginBottom: 24 }}>
        Update group details, timezone, or manage deletion and recovery.
      </p>
      <GroupSettingsForm
        groupId={groupId}
        initialName={row.group.name}
        initialDescription={row.group.description}
        initialTimezone={row.group.timezone}
        initialAvatarKind={avatarKind}
        status={row.group.status}
        restoreUntil={row.group.restoreUntil?.toISOString() ?? null}
        transferCandidates={candidates
          .filter((c): c is { userId: string; displayName: string; role: "admin" | "member" } => c.role !== "owner")}
      />
    </main>
  );
}
