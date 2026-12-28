import { createHmac, randomBytes } from "node:crypto";
import argon2 from "argon2";
import { Temporal } from "@js-temporal/polyfill";
import { env } from "@/lib/env";

const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 32 symbols, omits I and O.

export function dailyWindow(now: Date, timeZone: string) {
  const local = Temporal.Instant.fromEpochMilliseconds(now.getTime()).toZonedDateTimeISO(timeZone);
  const start = local.with({ hour: 0, minute: 0, second: 0, millisecond: 0, microsecond: 0, nanosecond: 0 });
  const end = start.add({ days: 1 });
  const localDate = `${start.year.toString().padStart(4, "0")}-${start.month.toString().padStart(2, "0")}-${start.day.toString().padStart(2, "0")}`;
  return { localDate, validFrom: new Date(start.epochMilliseconds), validUntil: new Date(end.epochMilliseconds), timezone: timeZone };
}

export function generateDailyCode() {
  const bytes = randomBytes(16);
  const symbols = Array.from(bytes, (byte) => alphabet[byte & 31]).join("");
  return symbols.match(/.{1,4}/g)?.join("-") ?? symbols;
}

export async function hashDailyCode(code: string) {
  return argon2.hash(code.replaceAll("-", "").toUpperCase(), { type: argon2.argon2id, memoryCost: 65_536, timeCost: 3, parallelism: 1 });
}

export async function verifyDailyCode(verifier: string, code: string) {
  try { return await argon2.verify(verifier, code.replaceAll("-", "").toUpperCase()); } catch { return false; }
}

export function codeFingerprint(code: string) {
  if (!env.CODE_FINGERPRINT_KEY) throw new Error("CODE_FINGERPRINT_KEY is required for credential uniqueness checks");
  return createHmac("sha256", env.CODE_FINGERPRINT_KEY).update(code.replaceAll("-", "").toUpperCase()).digest("hex");
}
