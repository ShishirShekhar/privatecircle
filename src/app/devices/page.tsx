import { desc, eq } from "drizzle-orm";
import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DeviceManager } from "@/components/device-manager";
import { getDb } from "@/lib/db";
import { devices } from "@/lib/db/schema";
import { DEVICE_COOKIE_NAME, deriveDeviceStatus, getCurrentDevice } from "@/lib/device-auth";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function DevicesPage() {
  const session = await getSession();
  if (!session) redirect("/");

  const db = getDb();
  const jar = await cookies();
  const current = await getCurrentDevice(db, session.userId, jar.get(DEVICE_COOKIE_NAME)?.value);
  const rows = await db
    .select({
      id: devices.id,
      platformDeviceId: devices.platformDeviceId,
      label: devices.label,
      verifiedAt: devices.verifiedAt,
      verificationMethod: devices.verificationMethod,
      revokedAt: devices.revokedAt,
      createdAt: devices.createdAt,
    })
    .from(devices)
    .where(eq(devices.userId, session.userId))
    .orderBy(desc(devices.createdAt));

  const items = rows.map((row) => ({
    id: row.id,
    platformDeviceId: row.platformDeviceId,
    label: row.label,
    status: deriveDeviceStatus(row),
    verificationMethod: row.verificationMethod,
    verifiedAt: row.verifiedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    isCurrentDevice: current?.id === row.id,
  }));

  return (
    <main className="form-page" style={{ width: "min(760px, 90vw)" }}>
      <Link href="/dashboard" className="back-link">← Back to circles</Link>
      <span className="eyebrow">Security &amp; devices</span>
      <h1>Your devices</h1>
      <p className="form-intro" style={{ marginBottom: 24 }}>
        Each browser device is tracked separately and must verify both its device identity and each group&apos;s daily code.
      </p>
      <DeviceManager initialDevices={items} currentDeviceId={current?.id ?? null} />
    </main>
  );
}
