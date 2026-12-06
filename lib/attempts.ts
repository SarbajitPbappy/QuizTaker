import { db } from "./db";
import { generateQuestions, gradeAttempt, Question } from "./ai";
import { randomToken } from "./crypto";

export async function generateForStudent(examId: string, studentDbId: string) {
  const exam = await db.exam.findUniqueOrThrow({ where: { id: examId } });
  const others = await db.attempt.findMany({ where: { examId }, select: { questionsJson: true }, take: 60, orderBy: { id: "desc" } });
  const avoid = others.flatMap((o) => (JSON.parse(o.questionsJson) as Question[]).map((q) => q.text.replace(/\s+/g, " ").slice(0, 160)));
  const questions = await generateQuestions(exam, { seed: randomToken(6), index: others.length + 1, avoid: avoid.slice(0, 300) });
  try {
    return await db.attempt.create({ data: { examId, studentId: studentDbId, questionsJson: JSON.stringify(questions) } });
  } catch {
    // another request created it first (unique constraint)
    return db.attempt.findUniqueOrThrow({ where: { examId_studentId: { examId, studentId: studentDbId } } });
  }
}

export function deadlineOf(startedAt: Date, durationMin: number) {
  return startedAt.getTime() + durationMin * 60_000;
}

export async function gradeAndSave(attemptId: string) {
  const a = await db.attempt.findUniqueOrThrow({ where: { id: attemptId }, include: { exam: true } });
  try {
    const qs = JSON.parse(a.questionsJson) as Question[];
    const r = await gradeAttempt(a.exam, qs, JSON.parse(a.answersJson));
    await db.attempt.update({
      where: { id: attemptId },
      data: { score: r.score, gradeJson: JSON.stringify(r.grades), feedback: r.feedback, status: a.status === "disqualified" ? "disqualified" : "graded" },
    });
    return { ok: true as const };
  } catch (e: any) {
    await db.attempt.update({ where: { id: attemptId }, data: { feedback: "Grading failed: " + String(e.message).slice(0, 300) } });
    return { ok: false as const, error: e.message as string };
  }
}

/** Close attempts whose time ran out without a submit (browser died, student left). Uses the last autosave. */
export async function sweepExpired(examId: string) {
  const open = await db.attempt.findMany({ where: { examId, status: "in_progress" }, include: { exam: true } });
  let closed = 0;
  for (const a of open) {
    if (a.startedAt && Date.now() > deadlineOf(a.startedAt, a.exam.durationMin) + 60_000) {
      await db.attempt.update({ where: { id: a.id }, data: { status: "submitted", submittedAt: new Date(deadlineOf(a.startedAt, a.exam.durationMin)) } });
      await db.event.create({ data: { attemptId: a.id, type: "auto_closed", detail: "time expired without submit; last autosave used" } });
      closed++;
    }
  }
  return closed;
}

/** Grade every submitted/disqualified attempt that has no score yet. */
export async function gradeAllUngraded(examId: string) {
  const todo = await db.attempt.findMany({ where: { examId, score: null, status: { in: ["submitted", "disqualified"] } }, select: { id: true } });
  let ok = 0; const errors: string[] = [];
  for (let i = 0; i < todo.length; i += 3) {
    await Promise.all(todo.slice(i, i + 3).map(async (t) => { const r = await gradeAndSave(t.id); r.ok ? ok++ : errors.push(r.error); }));
  }
  return { graded: ok, failed: errors.length, firstError: errors[0] };
}
