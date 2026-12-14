import { ok, fail, handle } from "@/lib/api";
import { db } from "@/lib/db";
import { loadAttempt } from "@/lib/studentAttempt";
import { deadlineOf } from "@/lib/schedule";
import { IMG_MAX_BYTES, IMG_MIN_BYTES, IMG_PER_ATTEMPT, IMG_PER_QUESTION, isJpeg } from "@/lib/images";
import type { Question } from "@/lib/ai";

/**
 * A photo of the student's handwritten solution to one math question (?q=<question id>).
 * Uploaded the moment it is taken, so nothing is lost if the timer ends. Only while the attempt is running.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { err, a } = await loadAttempt((await params).id);
    if (err) return err;
    if (a.status !== "in_progress") return fail("This attempt is closed", 403);
    if (Date.now() > deadlineOf(a.startedAt!, a.exam.durationMin, a.exam.closesAt) + 20_000) return fail("Time is up", 403);
    const q = new URL(req.url).searchParams.get("q") ?? "";
    const question = (JSON.parse(a.questionsJson) as Question[]).find((x) => x.id === q);
    if (!question || question.type !== "math") return fail("That question does not take photo answers", 400);
    const source = req.headers.get("x-source") === "gallery" ? "gallery" : "camera";
    if (source === "gallery" && !a.exam.allowGallery) return fail("Photos from the gallery are not allowed in this exam. Use the camera.", 403);
    const buf = Buffer.from(await req.arrayBuffer());
    if (buf.length < IMG_MIN_BYTES || buf.length > IMG_MAX_BYTES) return fail("The photo has a bad size; try again", 400);
    if (!isJpeg(buf)) return fail("Only JPEG photos are accepted", 400);
    if (a.imageCount >= IMG_PER_ATTEMPT) return fail("Too many photos in this exam", 400);
    if ((await db.answerImage.count({ where: { attemptId: a.id, questionId: q } })) >= IMG_PER_QUESTION) return fail(`At most ${IMG_PER_QUESTION} photos per question. Delete one first.`, 400);
    const img = await db.answerImage.create({ data: { attemptId: a.id, questionId: q, source, sizeBytes: buf.length, data: buf }, select: { id: true, questionId: true, source: true, createdAt: true } });
    await db.attempt.update({ where: { id: a.id }, data: { imageCount: { increment: 1 } } });
    return ok({ image: img });
  } catch (e) { return handle(e); }
}
