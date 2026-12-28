import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { auditEvents, devices } from "@/lib/db/schema";
import { DEVICE_COOKIE_NAME, canVerifyTargetDevice, extractRequestId, getCurrentDevice } from "@/lib/device-auth";
import { hasSameOrigin } from "@/lib/http";
import { getSession } from "@/lib/session";

const uuidSchema = z.string().uuid();

export async function POST(request: NextRequest, context: { params: Promise<{ deviceId: string }> }) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: "Request origin was not accepted." }, { status: 403 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const { deviceId } = await context.params;
  if (!uuidSchema.safeParse(deviceId).success) {
    return NextResponse.json({ error: "Invalid device identifier." }, { status: 400 });
  }

  const db = getDb();
  const requester = await getCurrentDevice(db, session.userId, request.cookies.get(DEVICE_COOKIE_NAME)?.value);
  const requestId = extractRequestId(request.headers);

  const outcome = await db.transaction(async (tx) => {
    // Serialize verification transitions per user so two pending devices cannot both bootstrap.
    await tx.execute(sql`select id from users where id = ${session.userId} for update`);

    const [target] = await tx
      .select({ id: devices.id, userId: devices.userId, platformDeviceId: devices.platformDeviceId, verifiedAt: devices.verifiedAt, revokedAt: devices.revokedAt })
      .from(devices)
      .where(and(eq(devices.id, deviceId), eq(devices.userId, session.userId)))
      .limit(1);

    const [countRow] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(devices)
      .where(and(eq(devices.userId, session.userId), isNotNull(devices.verifiedAt), isNull(devices.revokedAt)));

    const decision = canVerifyTargetDevice({
      actorUserId: session.userId,
      target: target ?? null,
      requester,
      verifiedDeviceCount: countRow?.count ?? 0,
    });

    if (!decision.allowed) return { ok: false as const, reason: decision.reason };

    const now = new Date();
    await tx
      .update(devices)
      .set({ verifiedAt: now, verificationMethod: decision.method, lastSeenAt: now })
      .where(and(eq(devices.id, deviceId), eq(devices.userId, session.userId), isNull(devices.revokedAt)));

    await tx.insert(auditEvents).values({
      actorUserId: session.userId,
      action: "device.verified",
      targetType: "device",
      targetId: deviceId,
      requestId,
      safeMetadata: { method: decision.method, requesterDeviceId: requester?.id ?? null },
    });

    return { ok: true as const, method: decision.method, verifiedAt: now, platformDeviceId: target!.platformDeviceId };
  });

  if (!outcome.ok) {
    const status = outcome.reason === "not_found" ? 404 : outcome.reason === "already_verified" ? 409 : 403;
    const message =
      outcome.reason === "not_found"
        ? "Device not found."
        : outcome.reason === "revoked"
          ? "Revoked devices cannot be verified."
          : outcome.reason === "already_verified"
            ? "This device is already verified."
            : "Use an existing verified device to approve this browser.";
    return NextResponse.json({ error: message, code: outcome.reason }, { status });
  }

  return NextResponse.json({
    deviceId,
    platformDeviceId: outcome.platformDeviceId,
    status: "verified",
    verificationMethod: outcome.method,
    verifiedAt: outcome.verifiedAt.toISOString(),
  });
}
