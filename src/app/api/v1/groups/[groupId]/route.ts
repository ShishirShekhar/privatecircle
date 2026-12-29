import { and, eq, isNull } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { auditEvents, deviceGroupGrants, groupMemberships, groups } from "@/lib/db/schema";
import { extractRequestId } from "@/lib/device-auth";
import {
  RESTORE_WINDOW_MS,
  canInitiateGroupDelete,
  canUpdateGroupSettings,
  isValidIanaTimezone,
} from "@/lib/group-management";
import { hasSameOrigin } from "@/lib/http";
import { getSession } from "@/lib/session";

const uuidSchema = z.string().uuid();
const patchSchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    description: z.string().trim().max(300).optional(),
    timezone: z.string().min(1).max(80).optional(),
    avatarKind: z.enum(["leaf", "sun", "moon", "spark"]).optional(),
  })
  .refine(
    (v) => v.name !== undefined || v.description !== undefined || v.timezone !== undefined || v.avatarKind !== undefined,
    { message: "Provide at least one field to update." },
  );

const deleteSchema = z.object({
  confirmName: z.string().trim().min(1).max(80),
});

export async function PATCH(request: NextRequest, context: { params: Promise<{ groupId: string }> }) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: "Request origin was not accepted." }, { status: 403 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const { groupId } = await context.params;
  if (!uuidSchema.safeParse(groupId).success) {
    return NextResponse.json({ error: "Invalid group identifier." }, { status: 400 });
  }

  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Check the group settings values." }, { status: 400 });
  }
  if (parsed.data.timezone !== undefined && !isValidIanaTimezone(parsed.data.timezone)) {
    return NextResponse.json({ error: "Choose a valid IANA timezone." }, { status: 400 });
  }

  const db = getDb();
  const requestId = extractRequestId(request.headers);

  const result = await db.transaction(async (tx) => {
    const [row] = await tx
      .select({ role: groupMemberships.role, groupStatus: groups.status })
      .from(groupMemberships)
      .innerJoin(groups, eq(groups.id, groupMemberships.groupId))
      .where(and(eq(groupMemberships.groupId, groupId), eq(groupMemberships.userId, session.userId), eq(groupMemberships.status, "active")))
      .limit(1);

    if (!row) return { ok: false as const, status: 404, error: "Group not found." };

    const decision = canUpdateGroupSettings({ actorRole: row.role, groupStatus: row.groupStatus });
    if (!decision.allowed) {
      return {
        ok: false as const,
        status: decision.reason === "not_owner" ? 403 : 423,
        error: decision.reason === "not_owner" ? "Only the group owner can update settings." : "Group is not active.",
      };
    }

    const updates: Partial<typeof groups.$inferInsert> = {};
    if (parsed.data.name !== undefined) updates.name = parsed.data.name;
    if (parsed.data.description !== undefined) updates.description = parsed.data.description;
    if (parsed.data.timezone !== undefined) updates.timezone = parsed.data.timezone;
    if (parsed.data.avatarKind !== undefined) updates.avatarKind = parsed.data.avatarKind;

    const [updated] = await tx
      .update(groups)
      .set(updates)
      .where(eq(groups.id, groupId))
      .returning({
        id: groups.id,
        name: groups.name,
        description: groups.description,
        timezone: groups.timezone,
        avatarKind: groups.avatarKind,
        status: groups.status,
      });

    await tx.insert(auditEvents).values({
      actorUserId: session.userId,
      groupId,
      action: "group.settings_updated",
      targetType: "group",
      targetId: groupId,
      requestId,
      safeMetadata: { fields: Object.keys(updates).join(",") },
    });

    return { ok: true as const, group: updated };
  });

  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ group: result.group }, { headers: { "cache-control": "no-store" } });
}

export async function DELETE(request: NextRequest, context: { params: Promise<{ groupId: string }> }) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: "Request origin was not accepted." }, { status: 403 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const { groupId } = await context.params;
  if (!uuidSchema.safeParse(groupId).success) {
    return NextResponse.json({ error: "Invalid group identifier." }, { status: 400 });
  }

  const parsed = deleteSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Type the exact group name to confirm deletion." }, { status: 400 });
  }

  const db = getDb();
  const now = new Date();
  const restoreUntil = new Date(now.getTime() + RESTORE_WINDOW_MS);
  const requestId = extractRequestId(request.headers);

  const result = await db.transaction(async (tx) => {
    const [row] = await tx
      .select({ role: groupMemberships.role, groupStatus: groups.status, groupName: groups.name })
      .from(groupMemberships)
      .innerJoin(groups, eq(groups.id, groupMemberships.groupId))
      .where(and(eq(groupMemberships.groupId, groupId), eq(groupMemberships.userId, session.userId), eq(groupMemberships.status, "active")))
      .limit(1);

    if (!row) return { ok: false as const, status: 404, error: "Group not found." };

    const decision = canInitiateGroupDelete({
      actorRole: row.role,
      groupStatus: row.groupStatus,
      groupName: row.groupName,
      confirmName: parsed.data.confirmName,
    });
    if (!decision.allowed) {
      const status = decision.reason === "not_owner" ? 403 : decision.reason === "confirmation_mismatch" ? 400 : 423;
      const error =
        decision.reason === "not_owner"
          ? "Only the group owner can delete this group."
          : decision.reason === "confirmation_mismatch"
            ? "Confirmation name does not match the group name."
            : "This group is already scheduled for deletion or deleted.";
      return { ok: false as const, status, error };
    }

    await tx
      .update(groups)
      .set({ status: "deletion_pending", deletionStartedAt: now, restoreUntil })
      .where(eq(groups.id, groupId));

    // Immediately shut off gateway access by revoking active device grants.
    await tx
      .update(deviceGroupGrants)
      .set({ revokedAt: now })
      .where(and(eq(deviceGroupGrants.groupId, groupId), isNull(deviceGroupGrants.revokedAt)));

    await tx.insert(auditEvents).values({
      actorUserId: session.userId,
      groupId,
      action: "group.deletion_started",
      targetType: "group",
      targetId: groupId,
      requestId,
      safeMetadata: { restoreUntil: restoreUntil.toISOString() },
    });

    return { ok: true as const, restoreUntil };
  });

  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(
    { status: "deletion_pending", restoreUntil: result.restoreUntil.toISOString() },
    { headers: { "cache-control": "no-store" } },
  );
}
