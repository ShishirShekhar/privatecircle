import { cookies } from "next/headers";
import { SignJWT, jwtVerify } from "jose";
import { env } from "@/lib/env";

const cookieName = "pc_session";
const issuer = "privatecircle";
const audience = "privatecircle-web";

function sessionKey() {
  if (!env.APP_SESSION_SECRET) throw new Error("APP_SESSION_SECRET is not configured");
  return new TextEncoder().encode(env.APP_SESSION_SECRET);
}

export async function createSession(user: { id: string; email: string }) {
  const token = await new SignJWT({ email: user.email })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.id)
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime("8h")
    .setJti(crypto.randomUUID())
    .sign(sessionKey());
  const jar = await cookies();
  jar.set(cookieName, token, { httpOnly: true, secure: env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 8 * 60 * 60 });
}

export async function getSession() {
  const token = (await cookies()).get(cookieName)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, sessionKey(), { issuer, audience, algorithms: ["HS256"] });
    if (!payload.sub || typeof payload.email !== "string") return null;
    return { userId: payload.sub, email: payload.email, sessionId: payload.jti ?? "" };
  } catch {
    return null;
  }
}

export async function destroySession() {
  (await cookies()).delete(cookieName);
}
