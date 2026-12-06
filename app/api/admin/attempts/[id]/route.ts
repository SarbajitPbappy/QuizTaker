import { z } from "zod";
import { requireAdmin, ok, handle } from "@/lib/api";
import { db } from "@/lib/db";
import { gradeAndSave } from "@/lib/attempts";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_: Request, { params }: Ctx) {
  const d = await requireAdmin(); if (d) return d;
  const a = await db.attempt.findUniqueOrThrow({
    where: { id: (await params).id },
    include: { student: true, events: { orderBy: { createdAt: "asc" } } },
  });
  return ok({
    attempt: {
      id: a.id, studentId: a.student.studentId, name: a.student.name, status: a.status, score: a.score, strikes: a.strikes,
      questions: JSON.parse(a.questionsJson), answers: JSON.parse(a.answersJson), grades: a.gradeJson ? JSON.parse(a.gradeJson) : null,
      feedback: a.feedback, events: a.events,
    },
  });
}

export async function POST(req: Request, { params }: Ctx) {
  const d = await requireAdmin(); if (d) return d;
  try {
    const { id } = await params;
    const b = z.object({
      action: z.enum(["regrade", "override", "disqualify", "reinstate", "reset"]),
      score: z.number().min(0).optional(),
    }).parse(await req.json());
    const a = await db.attempt.findUniqueOrThrow({ where: { id }, include: { exam: true } });
    if (b.action === "regrade") {
      const r = await gradeAndSave(id);
      return ok({ result: r });
    }
    if (b.action === "override") {
      if (b.score === undefined || b.score > a.exam.totalMarks) return ok({ error: "score out of range" });
      await db.attempt.update({ where: { id }, data: { score: b.score } });
    }
    if (b.action === "disqualify") await db.attempt.update({ where: { id }, data: { status: "disqualified", submittedAt: a.submittedAt ?? new Date() } });
    if (b.action === "reinstate") await db.attempt.update({ where: { id }, data: { status: a.score != null ? "graded" : "submitted", strikes: 0 } });
    if (b.action === "reset") // allow a retake with the same paper (e.g. technical failure)
      await db.attempt.update({ where: { id }, data: { status: "generated", startedAt: null, submittedAt: null, answersJson: "{}", score: null, gradeJson: null, feedback: null, strikes: 0 } });
    return ok();
  } catch (e) { return handle(e); }
}
