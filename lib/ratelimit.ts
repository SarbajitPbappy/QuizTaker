import { db } from "./db";

/** Database-backed limiter so it works across serverless instances. Returns false when over the limit. */
export async function rateLimit(key: string, max: number, windowMs: number): Promise<boolean> {
  const since = new Date(Date.now() - windowMs);
  const n = await db.rateHit.count({ where: { key, createdAt: { gt: since } } });
  if (n >= max) return false;
  await db.rateHit.create({ data: { key } });
  if (Math.random() < 0.02) await db.rateHit.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 3600_000) } } }).catch(() => {});
  return true;
}

export function clientIp(req: Request): string {
  return req.headers.get("x-real-ip") || req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
}
