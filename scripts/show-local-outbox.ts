import { createDecipheriv } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Pool } from "pg";

if (process.env.NODE_ENV === "production") {
  throw new Error("show-local-outbox is for local development only.");
}

function loadEnvLocal(): Record<string, string> {
  const path = resolve(".env.local");
  if (!existsSync(path)) return {};
  return Object.fromEntries(
    readFileSync(path, "utf8")
      .split(/\r?\n/)
      .flatMap((line) => {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) return [];
        const idx = trimmed.indexOf("=");
        if (idx < 1) return [];
        return [[trimmed.slice(0, idx).trim(), trimmed.slice(idx + 1)]];
      }),
  );
}

function decryptPayload(encoded: string, base64Key: string) {
  const key = Buffer.from(base64Key, "base64");
  if (key.length !== 32) throw new Error("EMAIL_OUTBOX_KEY must be base64 for 32 bytes.");
  const value = JSON.parse(encoded) as { v: number; iv: string; tag: string; ciphertext: string };
  if (value.v !== 1) throw new Error("Unsupported email outbox payload version.");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(value.iv, "base64url"));
  decipher.setAuthTag(Buffer.from(value.tag, "base64url"));
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(value.ciphertext, "base64url")),
    decipher.final(),
  ]).toString("utf8");
  return JSON.parse(plaintext) as { to: string; subject: string; text: string };
}

async function main() {
  const envLocal = loadEnvLocal();
  const databaseUrl = process.env.DATABASE_URL || envLocal.DATABASE_URL;
  const outboxKey = process.env.EMAIL_OUTBOX_KEY || envLocal.EMAIL_OUTBOX_KEY;
  if (!databaseUrl || !outboxKey) {
    throw new Error("DATABASE_URL and EMAIL_OUTBOX_KEY must be set in .env.local.");
  }

  const pool = new Pool({ connectionString: databaseUrl });
  try {
    const result = await pool.query<{
      recipient_email: string;
      status: string;
      created_at: Date;
      expires_at: Date | null;
      encrypted_payload: string | null;
    }>(
      `select recipient_email, status, created_at, expires_at, encrypted_payload
         from email_deliveries
        where kind in ('daily_group_code', 'group_invitation')
          and encrypted_payload is not null
          and (expires_at is null or expires_at > now())
        order by created_at desc
        limit 10`,
    );

    if (result.rows.length === 0) {
      console.log("No active unexpired daily-code or invitation emails queued in email_deliveries.");
      return;
    }

    for (const row of result.rows) {
      const mail = decryptPayload(row.encrypted_payload!, outboxKey);
      console.log("------------------------------------------------------------");
      console.log(`To: ${mail.to} (${row.status})`);
      console.log(`Subject: ${mail.subject}`);
      console.log(mail.text);
    }
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
