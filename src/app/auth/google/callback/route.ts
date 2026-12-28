import { createRemoteJWKSet, jwtVerify } from "jose";
import { NextRequest, NextResponse } from "next/server";
import { env } from "@/lib/env";
import { getDb } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { createSession } from "@/lib/session";

const googleKeys = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));

function fail(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

export async function GET(request: NextRequest) {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.APP_SESSION_SECRET || !env.DATABASE_URL) {
    return fail("Google sign-in is not configured yet.", 503);
  }
  const params = request.nextUrl.searchParams;
  const code = params.get("code");
  const state = params.get("state");
  const savedState = request.cookies.get("pc_oauth_state")?.value;
  const nonce = request.cookies.get("pc_oauth_nonce")?.value;
  const verifier = request.cookies.get("pc_oauth_verifier")?.value;
  if (!code || !state || !savedState || state !== savedState || !nonce || !verifier) return fail("Sign-in could not be verified. Please start again.");

  const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, redirect_uri: env.GOOGLE_REDIRECT_URI, grant_type: "authorization_code", code_verifier: verifier }),
    cache: "no-store",
  });
  if (!tokenResponse.ok) return fail("Google sign-in failed. Please retry.", 401);
  const tokenData = await tokenResponse.json() as { id_token?: string };
  if (!tokenData.id_token) return fail("Google did not return an identity token.", 401);
  let claims: Record<string, unknown>;
  try {
    const result = await jwtVerify(tokenData.id_token, googleKeys, { issuer: ["https://accounts.google.com", "accounts.google.com"], audience: env.GOOGLE_CLIENT_ID, algorithms: ["RS256"] });
    claims = result.payload;
  } catch {
    return fail("Google identity token was invalid.", 401);
  }
  if (claims.nonce !== nonce || claims.email_verified !== true || typeof claims.sub !== "string" || typeof claims.email !== "string" || typeof claims.name !== "string") {
    return fail("Google account details could not be verified.", 401);
  }
  const db = getDb();
  const emailNormalized = claims.email.toLowerCase();
  const [user] = await db.insert(users).values({ googleSubject: claims.sub, email: claims.email, emailNormalized, emailVerified: true, displayName: claims.name, googleAvatarUrl: typeof claims.picture === "string" ? claims.picture : null })
    .onConflictDoUpdate({ target: users.googleSubject, set: { email: claims.email, emailNormalized, emailVerified: true, displayName: claims.name, googleAvatarUrl: typeof claims.picture === "string" ? claims.picture : null, updatedAt: new Date() } })
    .returning({ id: users.id, email: users.email, status: users.status });
  if (!user || user.status !== "active") return fail("This account is not active.", 403);
  await createSession({ id: user.id, email: user.email });
  const response = NextResponse.redirect(new URL("/dashboard", env.APP_ORIGIN));
  for (const name of ["pc_oauth_state", "pc_oauth_nonce", "pc_oauth_verifier"]) response.cookies.delete(name);
  return response;
}
