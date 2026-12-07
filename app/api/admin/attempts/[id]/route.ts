import { z } from "zod";
import { guard, ok, fail, handle } from "@/lib/api";
import { db } from "@/lib/db";
import { attemptFor } from "@/lib/access";
import { gradeAndSave } from "@/lib/attempts";
import { manualDqReason, violationList } from "@/lib/dq";
import { audit } from "@/lib/audit";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_: Request, { params }: Ctx) {
  const g = await guard();
  if (g.err) return g.err;
  const base = await attemptFor(g.admin, (await params).id);
  if (!base) return fail("Not found", 404);
  const events = await db.event.findMany({ where: { attemptId: base.id }, orderBy: { createdAt: "asc" } });
  const images = await db.answerImage.findMany({ where: { attemptId: base.id }, orderBy: { createdAt: "asc" }, select: { id: true, questionId: true, source: true, createdAt: true } });
  return ok({
    attempt: {
      id: base.id, studentId: base.student.studentId, name: base.student.name, status: base.status, score: base.score, strikes: base.strikes,
      questions: JSON.parse(base.questionsJson), answers: JSON.parse(base.answersJson), grades: base.gradeJson ? JSON.parse(base.gradeJson) : null,
      feedback: base.feedback, dqReason: base.dqReason, violations: violationList(events), events, images,
    },
  });
}

export async function POST(req: Request, { params }: Ctx) {
  const g = await guard();
  if (g.err) return g.err;
  try {
    const { id } = await params;
    const a = await attemptFor(g.admin, id);
    if (!a) return fail("Not found", 404);
    const b = z.object({
      action: z.enum(["regrade", "override", "disqualify", "reinstate", "reset"]),
      score: z.number().min(0).optional(),
      reason: z.string().max(300).optional(),
    }).parse(await req.json());
    if (b.action === "regrade") {
      const r = await gradeAndSave(id);
      await audit(g.admin, "attempt_regraded", a.student.studentId, a.exam.title);
      return ok({ result: r });
    }
    if (b.action === "override") {
      if (b.score === undefined || b.score > a.exam.totalMarks) return fail("Score out of range");
      await db.attempt.update({ where: { id }, data: { score: b.score } });
      await audit(g.admin, "score_overridden", a.student.studentId, `${a.score ?? "-"} -> ${b.score} (${a.exam.title})`);
    }
    if (b.action === "disqualify") {
      await db.attempt.update({ where: { id }, data: { status: "disqualified", submittedAt: a.submittedAt ?? new Date(), dqReason: manualDqReason(g.admin.email, b.reason) } });
      await audit(g.admin, "disqualified", a.student.studentId, b.reason);
    }
    if (b.action === "reinstate") {
      await db.attempt.update({ where: { id }, data: { status: a.score != null ? "graded" : "submitted", strikes: 0, dqReason: null } });
      await audit(g.admin, "reinstated", a.student.studentId);
    }
    if (b.action === "reset") { // allow a retake with the same paper (e.g. technical failure)
      await db.attempt.update({ where: { id }, data: { status: "generated", startedAt: null, submittedAt: null, answersJson: "{}", score: null, gradeJson: null, feedback: null, strikes: 0, dqReason: null } });
      await db.snapshot.deleteMany({ where: { attemptId: id } });
      await audit(g.admin, "attempt_reset", a.student.studentId, a.exam.title);
    }
    return ok();
  } catch (e) { return handle(e); }
}

/** Delete one student's attempt (their paper, answers, result, events and photos). The student can then be given a fresh paper. */
export async function DELETE(_: Request, { params }: Ctx) {
  const g = await guard();
  if (g.err) return g.err;
  const a = await attemptFor(g.admin, (await params).id);
  if (!a) return fail("Not found", 404);
  await db.attempt.delete({ where: { id: a.id } });
  await audit(g.admin, "attempt_deleted", a.student.studentId, a.exam.title);
  return ok();
}
