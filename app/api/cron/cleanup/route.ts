import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { safeEqual } from "@/lib/crypto";
import { audit } from "@/lib/audit";
import { autoPurgeDays, purgeExamPhotos } from "@/lib/purge";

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
  // Closed exams whose PDF report was exported long enough ago: free the heavy photos (results and logs stay).
  let purgedExams = 0;
  const after = autoPurgeDays();
  if (after > 0) {
    const due = await db.exam.findMany({ where: { status: "closed", reportExportedAt: { lt: new Date(now - after * DAY) } }, select: { id: true } });
    for (const e of due) {
      const has = (await db.snapshot.count({ where: { attempt: { examId: e.id } } })) + (await db.answerImage.count({ where: { attempt: { examId: e.id } } }));
      if (has > 0) { await purgeExamPhotos(e.id); purgedExams++; }
    }
  }
  const summary = { purgedExams, rateHits: hits.count, otps: otps.count, mailLogs: mail.count, photos: snaps.count, photoRetentionDays: keepDays };
  await audit(null, "cleanup", undefined, JSON.stringify(summary));
  return NextResponse.json({ ok: true, ...summary });
}
