import { createHmac } from "node:crypto";
import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { rateLimitBuckets } from "@/lib/db/schema";
import { env } from "@/lib/env";

export async function consumeLimit(key: string, max: number, windowMs: number) {
  const now = new Date();
  const cutoff = new Date(now.getTime() - windowMs);
  const [row] = await getDb().insert(rateLimitBuckets).values({ bucketKey: key, windowStartedAt: now, count: 1, updatedAt: now })
    .onConflictDoUpdate({
      target: rateLimitBuckets.bucketKey,
      set: {
        windowStartedAt: sql`CASE WHEN ${rateLimitBuckets.windowStartedAt} <= ${cutoff} THEN ${now} ELSE ${rateLimitBuckets.windowStartedAt} END`,
        count: sql`CASE WHEN ${rateLimitBuckets.windowStartedAt} <= ${cutoff} THEN 1 ELSE ${rateLimitBuckets.count} + 1 END`,
        updatedAt: now,
      },
    }).returning({ count: rateLimitBuckets.count });
  return Boolean(row && row.count <= max);
}

export function privacyHash(value: string) {
  if (!env.APP_SESSION_SECRET) return "unavailable";
  return createHmac("sha256", env.APP_SESSION_SECRET).update(value).digest("hex").slice(0, 32);
}
