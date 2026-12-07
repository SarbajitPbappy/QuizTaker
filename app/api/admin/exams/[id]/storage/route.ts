import { guard, ok, fail, handle } from "@/lib/api";
import { db } from "@/lib/db";
import { examFor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { autoPurgeDays, purgeExamPhotos } from "@/lib/purge";

type Ctx = { params: Promise<{ id: string }> };

/** How much space this exam's photos use, and whether its report was already exported. */
export async function GET(_: Request, { params }: Ctx) {
  const g = await guard();
  if (g.err) return g.err;
  const x = await examFor(g.admin, (await params).id);
  if (!x) return fail("Exam not found", 404);
  const [snap, img] = await Promise.all([
    db.$queryRaw<{ n: bigint; b: bigint | null }[]>`select count(*) n, coalesce(sum(length(s.data)),0) b from "Snapshot" s join "Attempt" a on a.id = s."attemptId" where a."examId" = ${x.id}`,
    db.$queryRaw<{ n: bigint; b: bigint | null }[]>`select count(*) n, coalesce(sum(i."sizeBytes"),0) b from "AnswerImage" i join "Attempt" a on a.id = i."attemptId" where a."examId" = ${x.id}`,
  ]);
  const unfinished = await db.attempt.count({ where: { examId: x.id, status: { in: ["in_progress", "submitted"] } } });
  return ok({
    webcamPhotos: Number(snap[0].n), webcamBytes: Number(snap[0].b ?? 0),
    answerPhotos: Number(img[0].n), answerBytes: Number(img[0].b ?? 0),
    reportExportedAt: x.reportExportedAt, status: x.status, unfinished, autoPurgeDays: autoPurgeDays(),
  });
}

/**
 * POST { action: "exported" }  -> records that the teacher saved/printed the PDF report (unlocks "free space").
 * POST { action: "free", confirm: <exam title> } -> deletes the webcam photos and handwritten-answer photos of this exam.
 *   Results, scores, answer text and violation logs stay. Only allowed once the report was exported and the exam is closed.
 */
export async function POST(req: Request, { params }: Ctx) {
  const g = await guard();
  if (g.err) return g.err;
  try {
    const x = await examFor(g.admin, (await params).id);
    if (!x) return fail("Exam not found", 404);
    const b = await req.json().catch(() => ({}));
    if (b.action === "exported") {
      await db.exam.update({ where: { id: x.id }, data: { reportExportedAt: new Date() } });
      await audit(g.admin, "report_exported", x.title);
      return ok({});
    }
    if (b.action === "free") {
      if (!x.reportExportedAt) return fail("Download the PDF report first (Report button), so nothing is lost. Then you can free the space.");
      if (x.status !== "closed") return fail("Close the exam first.");
      if (String(b.confirm ?? "").trim() !== x.title) return fail("Type the exam's title exactly to confirm");
      const r = await purgeExamPhotos(x.id);
      await audit(g.admin, "photos_freed", x.title, `${r.webcam} webcam + ${r.answers} answer photo(s)`);
      return ok(r);
    }
    return fail("Unknown action");
  } catch (e) { return handle(e); }
}
