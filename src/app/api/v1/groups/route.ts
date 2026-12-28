import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { groupMemberships, groups } from "@/lib/db/schema";
import { hasSameOrigin } from "@/lib/http";
import { consumeLimit, privacyHash } from "@/lib/rate-limit";
import { getSession } from "@/lib/session";

const inputSchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(300).default(""),
  timezone: z.string().min(1).max(80),
  avatarKind: z.enum(["leaf", "sun", "moon", "spark"]),
});

function validTimezone(value: string) {
  try { new Intl.DateTimeFormat("en", { timeZone: value }); return true; } catch { return false; }
}

export async function POST(request: NextRequest) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: "Request origin was not accepted." }, { status: 403 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sign in to create a group." }, { status: 401 });
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const userAllowed = await consumeLimit(`group-create:user:${session.userId}`, 5, 24 * 60 * 60 * 1000);
  const ipAllowed = await consumeLimit(`group-create:ip:${privacyHash(ip)}`, 20, 60 * 60 * 1000);
  if (!userAllowed || !ipAllowed) return NextResponse.json({ error: "Too many group creation attempts. Try again later." }, { status: 429, headers: { "retry-after": "3600" } });
  const body = await request.json().catch(() => null);
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success || !validTimezone(parsed.data?.timezone ?? "")) return NextResponse.json({ error: "Check the group details and timezone." }, { status: 400 });

  const db = getDb();
  const [group] = await db.transaction(async (tx) => {
    const [created] = await tx.insert(groups).values({ name: parsed.data.name, description: parsed.data.description, timezone: parsed.data.timezone, avatarKind: parsed.data.avatarKind, ownerUserId: session.userId }).returning();
    await tx.insert(groupMemberships).values({ groupId: created.id, userId: session.userId, role: "owner", historyAccess: "all_history" });
    return [created];
  });
  return NextResponse.json({ group: { id: group.id, name: group.name, status: group.status, roomReady: false } }, { status: 201 });
}
