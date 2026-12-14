import { ok, fail } from "@/lib/api";
import { db } from "@/lib/db";
import { loadAttempt } from "@/lib/studentAttempt";
import { deadlineOf } from "@/lib/schedule";

type Ctx = { params: Promise<{ id: string; imgId: string }> };

/** The student looks at one of their own photos (thumbnail). */
export async function GET(_: Request, { params }: Ctx) {
  const { id, imgId } = await params;
  const { err, a } = await loadAttempt(id);
  if (err) return err;
  const img = await db.answerImage.findFirst({ where: { id: imgId, attemptId: a.id } });
  if (!img) return fail("Not found", 404);
  return new Response(new Uint8Array(img.data), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=600" } });
}

/** The student deletes one of their own photos (retake). Only while the exam is running. */
export async function DELETE(_: Request, { params }: Ctx) {
  const { id, imgId } = await params;
  const { err, a } = await loadAttempt(id);
  if (err) return err;
  if (a.status !== "in_progress" || Date.now() > deadlineOf(a.startedAt!, a.exam.durationMin, a.exam.closesAt) + 20_000) return fail("This attempt is closed", 403);
  const res = await db.answerImage.deleteMany({ where: { id: imgId, attemptId: a.id } });
  if (res.count) await db.attempt.update({ where: { id: a.id }, data: { imageCount: { decrement: 1 } } });
  return ok({ deleted: res.count });
}
