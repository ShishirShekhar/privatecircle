import { and, eq, inArray } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ensureTodayDailyCredential } from "@/lib/daily-credential-service";
import { getDb } from "@/lib/db";
import { groupMemberships, groups } from "@/lib/db/schema";
import { hasSameOrigin } from "@/lib/http";
import { consumeLimit } from "@/lib/rate-limit";
import { getSession } from "@/lib/session";

const uuidSchema = z.string().uuid();

export async function POST(request: NextRequest, context: { params: Promise<{ groupId: string }> }) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: "Request origin was not accepted." }, { status: 403 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const { groupId } = await context.params;
  if (!uuidSchema.safeParse(groupId).success) {
    return NextResponse.json({ error: "Invalid group identifier." }, { status: 400 });
  }

  const allowed = await consumeLimit(`daily-rotate:${groupId}:${session.userId}`, 10, 60 * 60 * 1000);
  if (!allowed) {
    return NextResponse.json({ error: "Too many attempts. Try again later." }, { status: 429, headers: { "retry-after": "3600" } });
  }

  const db = getDb();
  const [membership] = await db
    .select({ role: groupMemberships.role })
    .from(groupMemberships)
    .innerJoin(groups, eq(groups.id, groupMemberships.groupId))
    .where(
      and(
        eq(groupMemberships.groupId, groupId),
        eq(groupMemberships.userId, session.userId),
        eq(groupMemberships.status, "active"),
        eq(groups.status, "active"),
        inArray(groupMemberships.role, ["owner", "admin"]),
      ),
    )
    .limit(1);

  if (!membership) {
    return NextResponse.json({ error: "Only the group owner or an admin can generate today's code." }, { status: 403 });
  }

  const result = await ensureTodayDailyCredential(db, groupId);
  return NextResponse.json(
    {
      status: result.status,
      localDate: result.localDate,
      validUntil: result.validUntil.toISOString(),
      emailStatus: result.emailsSent > 0 ? "sent" : result.emailsQueued > 0 ? "queued" : "unchanged",
    },
    { headers: { "cache-control": "no-store" } },
  );
}
