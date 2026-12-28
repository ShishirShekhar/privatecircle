import { desc, eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { devices } from "@/lib/db/schema";
import { DEVICE_COOKIE_NAME, deriveDeviceStatus, getCurrentDevice } from "@/lib/device-auth";
import { getSession } from "@/lib/session";

export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const db = getDb();
  const current = await getCurrentDevice(db, session.userId, request.cookies.get(DEVICE_COOKIE_NAME)?.value);
  const rows = await db
    .select({
      id: devices.id,
      platformDeviceId: devices.platformDeviceId,
      label: devices.label,
      verifiedAt: devices.verifiedAt,
      verificationMethod: devices.verificationMethod,
      lastSeenAt: devices.lastSeenAt,
      revokedAt: devices.revokedAt,
      createdAt: devices.createdAt,
    })
    .from(devices)
    .where(eq(devices.userId, session.userId))
    .orderBy(desc(devices.createdAt));

  return NextResponse.json(
    {
      currentDeviceId: current?.id ?? null,
      devices: rows.map((row) => ({
        id: row.id,
        platformDeviceId: row.platformDeviceId,
        label: row.label,
        status: deriveDeviceStatus(row),
        verificationMethod: row.verificationMethod,
        verifiedAt: row.verifiedAt?.toISOString() ?? null,
        lastSeenAt: row.lastSeenAt?.toISOString() ?? null,
        revokedAt: row.revokedAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
        isCurrentDevice: current?.id === row.id,
      })),
    },
    { headers: { "cache-control": "no-store" } },
  );
}
