import { cookies } from "next/headers";
import { and, eq, gt, isNull } from "drizzle-orm";
import { SignJWT, jwtVerify } from "jose";
import { getDb } from "@/lib/db";
import { sessions } from "@/lib/db/schema";
import { env } from "@/lib/env";

const cookieName = "pc_session";
const issuer = "privatecircle";
const audience = "privatecircle-web";

function sessionKey() {
  if (!env.APP_SESSION_SECRET) throw new Error("APP_SESSION_SECRET is not configured");
  return new TextEncoder().encode(env.APP_SESSION_SECRET);
}

export async function createSession(user: { id: string; email: string }) {
  const tokenId = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + 8 * 60 * 60 * 1000);
  const token = await new SignJWT({ email: user.email })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.id)
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime("8h")
    .setJti(tokenId)
    .sign(sessionKey());
  await getDb().insert(sessions).values({ tokenId, userId: user.id, expiresAt });
  const jar = await cookies();
  jar.set(cookieName, token, { httpOnly: true, secure: env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 8 * 60 * 60 });
}

export async function getSession() {
  const token = (await cookies()).get(cookieName)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, sessionKey(), { issuer, audience, algorithms: ["HS256"] });
    if (!payload.sub || typeof payload.email !== "string") return null;
    const [stored] = await getDb().select({ id: sessions.id }).from(sessions).where(and(eq(sessions.tokenId, payload.jti ?? ""), eq(sessions.userId, payload.sub), isNull(sessions.revokedAt), gt(sessions.expiresAt, new Date()))).limit(1);
    if (!stored) return null;
    return { userId: payload.sub, email: payload.email, sessionId: payload.jti ?? "" };
  } catch {
    return null;
  }
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(cookieName)?.value;
  if (token && env.APP_SESSION_SECRET) {
    try {
      const { payload } = await jwtVerify(token, sessionKey(), { issuer, audience, algorithms: ["HS256"] });
      if (payload.jti) await getDb().update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.tokenId, payload.jti));
    } catch { /* Expired or invalid sessions are still cleared locally. */ }
  }
  jar.delete(cookieName);
}
