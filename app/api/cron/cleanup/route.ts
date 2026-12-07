import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { safeEqual } from "@/lib/crypto";
import { audit } from "@/lib/audit";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const DAY = 86_400_000;

/**
 * Daily housekeeping, called by Vercel Cron (see vercel.json) with `Authorization: Bearer $CRON_SECRET`.
 * Removes expired rate-limit hits and PINs, old mail logs, and webcam photos past the retention period.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization") ?? "";
  if (!secret || !safeEqual(auth, `Bearer ${secret}`)) return NextResponse.json({ ok: false }, { status: 401 });

  const keepDays = Math.max(1, Number(process.env.SNAPSHOT_RETENTION_DAYS ?? 365));
  const now = Date.now();
  const [hits, otps, mail, snaps] = await Promise.all([
    db.rateHit.deleteMany({ where: { createdAt: { lt: new Date(now - DAY) } } }),
    db.otp.deleteMany({ where: { createdAt: { lt: new Date(now - DAY) } } }),
    db.mailLog.deleteMany({ where: { createdAt: { lt: new Date(now - 90 * DAY) } } }),
    db.snapshot.deleteMany({ where: { createdAt: { lt: new Date(now - keepDays * DAY) } } }),
  ]);
  const summary = { rateHits: hits.count, otps: otps.count, mailLogs: mail.count, photos: snaps.count, photoRetentionDays: keepDays };
  await audit(null, "cleanup", undefined, JSON.stringify(summary));
  return NextResponse.json({ ok: true, ...summary });
}
