import { db } from "./db";
import { generateQuestions, gradeAttempt, Question } from "./ai";
import { randomToken } from "./crypto";

export async function generateForStudent(examId: string, studentDbId: string) {
  const exam = await db.exam.findUniqueOrThrow({ where: { id: examId } });
  const index = await db.attempt.count({ where: { examId } });
  const questions = await generateQuestions(exam, { seed: randomToken(6), index: index + 1 });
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
