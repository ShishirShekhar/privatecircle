import { createHash, randomBytes } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { devices } from "@/lib/db/schema";
import { hasSameOrigin } from "@/lib/http";
import { getSession } from "@/lib/session";

const cookieName = "pc_device";

export async function POST(request: NextRequest) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: "Request origin was not accepted." }, { status: 403 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const db = getDb();
  const current = request.cookies.get(cookieName)?.value;
  if (current) {
    const hash = createHash("sha256").update(current).digest("hex");
    const [existing] = await db.select({ id: devices.id, platformDeviceId: devices.platformDeviceId, verifiedAt: devices.verifiedAt }).from(devices).where(and(eq(devices.cookieHash, hash), eq(devices.userId, session.userId), isNull(devices.revokedAt))).limit(1);
    if (existing) return NextResponse.json({ deviceId: existing.platformDeviceId, status: existing.verifiedAt ? "verified" : "pending_verification" });
  }
  const secret = randomBytes(32).toString("base64url");
  const platformDeviceId = `PC_${randomBytes(12).toString("base64url")}`;
  const [device] = await db.insert(devices).values({ userId: session.userId, platformDeviceId, cookieHash: createHash("sha256").update(secret).digest("hex"), label: request.headers.get("user-agent")?.slice(0, 120) ?? "Browser device" }).returning({ platformDeviceId: devices.platformDeviceId });
  const response = NextResponse.json({ deviceId: device.platformDeviceId, status: "pending_verification" }, { status: 201 });
  response.cookies.set(cookieName, secret, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", maxAge: 365 * 24 * 60 * 60 });
  return response;
}
