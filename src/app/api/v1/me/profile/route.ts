import { eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { validateDisplayName } from "@/lib/account";
import { getDb } from "@/lib/db";
import { auditEvents, users } from "@/lib/db/schema";
import { extractRequestId } from "@/lib/device-auth";
import { hasSameOrigin } from "@/lib/http";
import { getSession } from "@/lib/session";

const bodySchema = z.object({ displayName: z.string() });

export async function PATCH(request: NextRequest) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: "Request origin was not accepted." }, { status: 403 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  const displayName = parsed.success ? validateDisplayName(parsed.data.displayName) : null;
  if (!displayName) {
    return NextResponse.json({ error: "Display name must be between 2 and 60 characters." }, { status: 400 });
  }

  const db = getDb();
  const requestId = extractRequestId(request.headers);

  await db.transaction(async (tx) => {
    await tx.update(users).set({ displayName, updatedAt: new Date() }).where(eq(users.id, session.userId));
    await tx.insert(auditEvents).values({
      actorUserId: session.userId,
      action: "account.profile_updated",
      targetType: "user",
      targetId: session.userId,
      requestId,
      safeMetadata: {},
    });
  });

  return NextResponse.json({ displayName }, { headers: { "cache-control": "no-store" } });
}
