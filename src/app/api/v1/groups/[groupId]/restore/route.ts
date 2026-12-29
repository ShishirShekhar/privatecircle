import { and, eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { auditEvents, groupMemberships, groups } from "@/lib/db/schema";
import { extractRequestId } from "@/lib/device-auth";
import { canRestoreGroup } from "@/lib/group-management";
import { hasSameOrigin } from "@/lib/http";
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

  const db = getDb();
  const now = new Date();
  const requestId = extractRequestId(request.headers);

  const result = await db.transaction(async (tx) => {
    const [row] = await tx
      .select({ role: groupMemberships.role, groupStatus: groups.status, restoreUntil: groups.restoreUntil })
      .from(groupMemberships)
      .innerJoin(groups, eq(groups.id, groupMemberships.groupId))
      .where(and(eq(groupMemberships.groupId, groupId), eq(groupMemberships.userId, session.userId), eq(groupMemberships.status, "active")))
      .limit(1);

    if (!row) return { ok: false as const, status: 404, error: "Group not found." };

    const decision = canRestoreGroup({
      actorRole: row.role,
      groupStatus: row.groupStatus,
      restoreUntil: row.restoreUntil,
      now,
    });
    if (!decision.allowed) {
      const status = decision.reason === "not_owner" ? 403 : decision.reason === "restore_window_expired" ? 410 : 409;
      const error =
        decision.reason === "not_owner"
          ? "Only the group owner can restore this group."
          : decision.reason === "restore_window_expired"
            ? "The 14-day restore window has expired."
            : "This group is not pending deletion.";
      return { ok: false as const, status, error };
    }

    await tx
      .update(groups)
      .set({
        status: "active",
        deletionStartedAt: null,
        restoreUntil: null,
        warningSentAt: null,
        scheduledDeletionAt: null,
      })
      .where(eq(groups.id, groupId));

    await tx.insert(auditEvents).values({
      actorUserId: session.userId,
      groupId,
      action: "group.restored",
      targetType: "group",
      targetId: groupId,
      requestId,
      safeMetadata: {},
    });

    return { ok: true as const };
  });

  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ status: "active" }, { headers: { "cache-control": "no-store" } });
}
