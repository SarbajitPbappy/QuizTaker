import { ok, fail, handle } from "@/lib/api";
import { db } from "@/lib/db";
import { loadAttempt } from "@/lib/studentAttempt";

const MAX_BYTES = 80_000;
const MAX_PER_ATTEMPT = 200;

/** Webcam photo (JPEG) uploaded periodically during the exam. 3 queries; the rate/size caps need no extra lookups. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { err, a } = await loadAttempt((await params).id);
    if (err) return err;
    if (a.status !== "in_progress" || !a.exam.requireCamera) return ok({ skipped: true });
    const buf = Buffer.from(await req.arrayBuffer());
    if (buf.length < 500 || buf.length > MAX_BYTES) return fail("Bad image size");
    if (!(buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff)) return fail("Not a JPEG");
    if (a.lastSnapshotAt && Date.now() - a.lastSnapshotAt.getTime() < 10_000) return ok({ skipped: true }); // too frequent
    if (a.snapshotCount >= MAX_PER_ATTEMPT) return ok({ skipped: true });
    await db.snapshot.create({ data: { attemptId: a.id, data: buf } });
    await db.attempt.update({ where: { id: a.id }, data: { lastSnapshotAt: new Date(), snapshotCount: { increment: 1 } } });
    return ok();
  } catch (e) { return handle(e); }
}
