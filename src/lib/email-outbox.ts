import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { env } from "@/lib/env";

export type EmailPayload = { to: string; subject: string; text: string };

function outboxKey() {
  if (!env.EMAIL_OUTBOX_KEY) throw new Error("EMAIL_OUTBOX_KEY is required to persist email retries");
  const key = Buffer.from(env.EMAIL_OUTBOX_KEY, "base64");
  if (key.length !== 32) throw new Error("EMAIL_OUTBOX_KEY must be base64 for exactly 32 bytes");
  return key;
}

export function encryptEmailPayload(payload: EmailPayload) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", outboxKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(payload), "utf8"), cipher.final()]);
  return JSON.stringify({ v: 1, iv: iv.toString("base64url"), tag: cipher.getAuthTag().toString("base64url"), ciphertext: ciphertext.toString("base64url") });
}

export function decryptEmailPayload(encoded: string): EmailPayload {
  const value = JSON.parse(encoded) as { v: number; iv: string; tag: string; ciphertext: string };
  if (value.v !== 1) throw new Error("Unsupported email outbox payload version");
  const decipher = createDecipheriv("aes-256-gcm", outboxKey(), Buffer.from(value.iv, "base64url"));
  decipher.setAuthTag(Buffer.from(value.tag, "base64url"));
  const plaintext = Buffer.concat([decipher.update(Buffer.from(value.ciphertext, "base64url")), decipher.final()]).toString("utf8");
  return JSON.parse(plaintext) as EmailPayload;
}

export async function sendEmail(payload: EmailPayload) {
  if (!env.RESEND_API_KEY) return { sent: false as const, reason: "provider_not_configured" };
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ from: env.EMAIL_FROM, to: [payload.to], subject: payload.subject, text: payload.text }),
    cache: "no-store",
  });
  if (!response.ok) return { sent: false as const, reason: `provider_http_${response.status}` };
  const result = await response.json().catch(() => ({})) as { id?: string };
  return { sent: true as const, id: result.id ?? null };
}
