import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { dailyCredentials, emailDeliveries, groupMemberships, groups, users } from "@/lib/db/schema";
import { codeFingerprint, dailyWindow, generateDailyCode, hashDailyCode } from "@/lib/daily-code";
import { decryptEmailPayload, encryptEmailPayload, sendEmail } from "@/lib/email-outbox";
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
  let code = "";
  for (let attempt = 0; attempt < 5; attempt++) {
    code = generateDailyCode();
    const [collision] = await db.select({ id: dailyCredentials.id }).from(dailyCredentials).where(eq(dailyCredentials.fingerprint, codeFingerprint(code))).limit(1);
    if (!collision) break;
    if (attempt === 4) return NextResponse.json({ error: "Could not safely create a unique daily code. Try again." }, { status: 503 });
  }
  const window = dailyWindow(new Date(), parsed.data.timezone);
  const verifier = await hashDailyCode(code);
  const [createdGroup, delivery] = await db.transaction(async (tx) => {
    const [created] = await tx.insert(groups).values({ name: parsed.data.name, description: parsed.data.description, timezone: parsed.data.timezone, avatarKind: parsed.data.avatarKind, ownerUserId: session.userId }).returning();
    await tx.insert(groupMemberships).values({ groupId: created.id, userId: session.userId, role: "owner", historyAccess: "all_history" });
    const [owner] = await tx.select({ email: users.email }).from(users).where(eq(users.id, session.userId)).limit(1);
    await tx.insert(dailyCredentials).values({ groupId: created.id, localDate: window.localDate, timezoneSnapshot: window.timezone, validFrom: window.validFrom, validUntil: window.validUntil, verifier, fingerprint: codeFingerprint(code), status: "current" });
    const encryptedPayload = encryptEmailPayload({ to: owner.email, subject: `Today's access code for ${created.name}`, text: `Group: ${created.name}\nDate: ${window.localDate} (${window.timezone})\nCode: ${code}\nExpires: ${window.validUntil.toISOString()}\n\nShare privately with group members. Do not post publicly.` });
    const [mail] = await tx.insert(emailDeliveries).values({ kind: "daily_group_code", groupId: created.id, recipientUserId: session.userId, recipientEmail: owner.email, dedupeKey: `daily-code:${created.id}:${window.localDate}:${session.userId}`, encryptedPayload, expiresAt: window.validUntil }).returning({ id: emailDeliveries.id, encryptedPayload: emailDeliveries.encryptedPayload });
    return [created, mail];
  });
  const outcome = await sendEmail(decryptEmailPayload(delivery.encryptedPayload!));
  await db.update(emailDeliveries).set({ status: outcome.sent ? "sent" : "pending", sentAt: outcome.sent ? new Date() : null, providerMessageId: outcome.sent ? outcome.id : null, attemptCount: 1, lastErrorCode: outcome.sent ? null : outcome.reason, encryptedPayload: outcome.sent ? null : delivery.encryptedPayload }).where(eq(emailDeliveries.id, delivery.id));
  return NextResponse.json({ group: { id: createdGroup.id, name: createdGroup.name, status: createdGroup.status, roomReady: false }, dailyCodeEmail: outcome.sent ? "sent" : "queued" }, { status: 201 });
}
