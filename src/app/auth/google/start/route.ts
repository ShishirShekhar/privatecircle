import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { env } from "@/lib/env";

const cookieOptions = { httpOnly: true, secure: env.NODE_ENV === "production", sameSite: "lax" as const, path: "/", maxAge: 600 };
const base64url = (bytes: Buffer) => bytes.toString("base64url");

export async function GET() {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    return NextResponse.json({ error: "Google sign-in is not configured yet." }, { status: 503 });
  }
  const state = base64url(randomBytes(32));
  const nonce = base64url(randomBytes(32));
  const verifier = base64url(randomBytes(48));
  const challenge = base64url(createHash("sha256").update(verifier).digest());
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: env.GOOGLE_REDIRECT_URI,
    response_type: "code",
    scope: "openid email profile",
    state,
    nonce,
    code_challenge: challenge,
    code_challenge_method: "S256",
    access_type: "online",
  }).toString();
  const response = NextResponse.redirect(url);
  response.cookies.set("pc_oauth_state", state, cookieOptions);
  response.cookies.set("pc_oauth_nonce", nonce, cookieOptions);
  response.cookies.set("pc_oauth_verifier", verifier, cookieOptions);
  return response;
}
