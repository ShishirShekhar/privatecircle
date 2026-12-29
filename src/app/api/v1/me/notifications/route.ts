import { desc, eq, inArray, or } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { formatNotificationSummary } from "@/lib/account";
import { getDb } from "@/lib/db";
import { auditEvents, groupMemberships, groups, notificationPreferences } from "@/lib/db/schema";
import { hasSameOrigin } from "@/lib/http";
import { getSession } from "@/lib/session";

const patchSchema = z.object({ browserNotificationsEnabled: z.boolean() });

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const db = getDb();
  const [prefs] = await db
    .select({ browserNotificationsEnabled: notificationPreferences.browserNotificationsEnabled })
    .from(notificationPreferences)
    .where(eq(notificationPreferences.userId, session.userId))
    .limit(1);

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

  return NextResponse.json(
    {
      browserNotificationsEnabled: prefs?.browserNotificationsEnabled ?? false,
      notifications: events.map((event) => ({
        id: event.id,
        action: event.action,
        summary: formatNotificationSummary(event.action, event.groupId ? groupNames.get(event.groupId) : null),
        groupId: event.groupId,
        occurredAt: event.occurredAt.toISOString(),
      })),
    },
    { headers: { "cache-control": "no-store" } },
  );
}

export async function PATCH(request: NextRequest) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: "Request origin was not accepted." }, { status: 403 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Provide a boolean browserNotificationsEnabled value." }, { status: 400 });
  }

  const db = getDb();
  const now = new Date();
  await db
    .insert(notificationPreferences)
    .values({ userId: session.userId, browserNotificationsEnabled: parsed.data.browserNotificationsEnabled, updatedAt: now })
    .onConflictDoUpdate({
      target: notificationPreferences.userId,
      set: { browserNotificationsEnabled: parsed.data.browserNotificationsEnabled, updatedAt: now },
    });

  return NextResponse.json(
    { browserNotificationsEnabled: parsed.data.browserNotificationsEnabled },
    { headers: { "cache-control": "no-store" } },
  );
}
