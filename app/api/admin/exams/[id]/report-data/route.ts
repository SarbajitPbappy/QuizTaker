import { guard, ok, fail } from "@/lib/api";
import { db } from "@/lib/db";
import { examFor } from "@/lib/access";
import { sweepExpired } from "@/lib/attempts";
import { violationList } from "@/lib/dq";

/**
 * Everything the printable report needs, per student who attempted the exam:
 * unique paper, answers, marks, disqualification reason + the violations behind it, and webcam photo references.
 * Query: ?photos=12 (evenly sampled per student, default 12) or ?photos=all.  ?student=<studentId> limits to one student.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard();
  if (g.err) return g.err;
  const { id } = await params;
  const exam = await examFor(g.admin, id);
  if (!exam) return fail("Exam not found", 404);
  await sweepExpired(id);
  const u = new URL(req.url);
  const photosParam = u.searchParams.get("photos") ?? "12";
  const maxPhotos = photosParam === "all" ? Infinity : Math.max(0, Math.min(200, Number(photosParam) || 12));
  const only = u.searchParams.get("student");

  const attempts = await db.attempt.findMany({
    where: { examId: id, startedAt: { not: null }, ...(only ? { student: { studentId: only } } : {}) },
    include: { student: true, events: { where: { strike: true }, orderBy: { createdAt: "asc" } }, snapshots: { orderBy: { createdAt: "asc" }, select: { id: true, createdAt: true } }, answerImages: { orderBy: { createdAt: "asc" }, select: { id: true, questionId: true, source: true } } },
    orderBy: { student: { studentId: "asc" } },
  });
  const enrolled = await db.examStudent.count({ where: { examId: id } });
  // The section each student belongs to, as labelled by the exam owner.
  const secRows = exam.ownerId ? await db.rosterEntry.findMany({ where: { adminId: exam.ownerId, studentId: { in: attempts.map((x) => x.studentId) } }, select: { studentId: true, section: true } }) : [];
  const sectionOf = new Map(secRows.map((r) => [r.studentId, r.section]));

  return ok({
    exam: { title: exam.title, section: exam.section, totalMarks: exam.totalMarks, durationMin: exam.durationMin, maxStrikes: exam.maxStrikes, autoDisqualify: exam.autoDisqualify, requireCamera: exam.requireCamera },
    generatedAt: new Date().toISOString(),
    enrolled,
    students: attempts.map((a) => {
      const snaps = a.snapshots;
      const step = snaps.length > maxPhotos ? snaps.length / maxPhotos : 1;
      const picked = maxPhotos === 0 ? [] : step === 1 ? snaps : Array.from({ length: maxPhotos }, (_, i) => snaps[Math.min(snaps.length - 1, Math.floor(i * step))]);
      return {
        studentId: a.student.studentId, section: sectionOf.get(a.studentId) ?? null, name: a.student.name, email: a.student.email,
        status: a.status, score: a.score, strikes: a.strikes, startedAt: a.startedAt, submittedAt: a.submittedAt,
        dqReason: a.status === "disqualified" ? a.dqReason ?? "Disqualified (no reason recorded)" : null,
        violations: violationList(a.events),
        questions: JSON.parse(a.questionsJson), answers: JSON.parse(a.answersJson), grades: a.gradeJson ? JSON.parse(a.gradeJson) : null,
        feedback: a.feedback,
        images: a.answerImages,
        photoCount: snaps.length,
        photos: picked.map((p) => ({ id: p.id, at: p.createdAt })),
      };
    }),
  });
}
