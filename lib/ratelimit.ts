import { randomUUID } from "node:crypto";
import { db } from "./db";

/**
 * Database-backed limiter (works across serverless instances), one statement per check:
 * counts recent hits for the key and records this one only if under the limit. Returns false when over the limit.
 */
export async function rateLimit(key: string, max: number, windowMs: number): Promise<boolean> {
  const since = new Date(Date.now() - windowMs);
  const rows = await db.$queryRaw<{ id: string }[]>`
    WITH c AS (SELECT count(*)::int AS n FROM "RateHit" WHERE "key" = ${key} AND "createdAt" > ${since})
    INSERT INTO "RateHit" ("id", "key", "createdAt")
    SELECT ${randomUUID()}, ${key}, (NOW() AT TIME ZONE 'UTC') FROM c WHERE c.n < ${max}
    RETURNING "id"`;
  if (Math.random() < 0.02) await db.rateHit.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 3600_000) } } }).catch(() => {});
  return rows.length === 1;
}

export function clientIp(req: Request): string {
  return req.headers.get("x-real-ip") || req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
}
