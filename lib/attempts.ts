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
    const rows = qs.some((q) => q.type === "math") ? await db.answerImage.findMany({ where: { attemptId }, orderBy: { createdAt: "asc" }, select: { questionId: true, data: true } }) : [];
    const photos: Record<string, Buffer[]> = {};
    for (const r of rows) (photos[r.questionId] ??= []).push(Buffer.from(r.data));
    const r = await gradeAttempt(a.exam, qs, JSON.parse(a.answersJson), photos);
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

/** Close attempts whose time ran out without a submit (browser died, student left). Uses the last autosave. One statement for the whole exam. */
export async function sweepExpired(examId: string) {
  const rows = await db.$queryRaw<{ attemptId: string }[]>`
    WITH closed AS (
      UPDATE "Attempt" a
      SET "status" = 'submitted', "submittedAt" = a."startedAt" + (e."durationMin" * INTERVAL '1 minute')
      FROM "Exam" e
      WHERE e."id" = a."examId" AND a."examId" = ${examId} AND a."status" = 'in_progress' AND a."startedAt" IS NOT NULL
        AND (NOW() AT TIME ZONE 'UTC') > a."startedAt" + (e."durationMin" * INTERVAL '1 minute') + INTERVAL '60 seconds'
      RETURNING a."id"
    )
    INSERT INTO "Event" ("id", "attemptId", "type", "detail", "strike")
    SELECT md5(random()::text || c."id"), c."id", 'auto_closed', 'time expired without submit; last autosave used', false FROM closed c
    RETURNING "attemptId"`;
  return rows.length;
}

/**
 * Grading is a background job, never something a student waits for. This claims an attempt (so two requests can
 * never grade the same paper) and grades it. A claim older than 3 minutes counts as abandoned and can be retaken.
 */
export async function gradeIfUnclaimed(attemptId: string) {
  const claimed = await db.$queryRaw<{ id: string }[]>`
    UPDATE "Attempt" SET "gradeClaimedAt" = (NOW() AT TIME ZONE 'UTC')
    WHERE "id" = ${attemptId} AND "score" IS NULL AND "status" IN ('submitted', 'disqualified')
      AND ("gradeClaimedAt" IS NULL OR "gradeClaimedAt" < (NOW() AT TIME ZONE 'UTC') - INTERVAL '3 minutes')
    RETURNING "id"`;
  if (!claimed.length) return { ok: false as const, error: "already being graded or already graded" };
  return gradeAndSave(attemptId);
}

/** Grade up to `limit` ungraded papers of an exam, a couple at a time (keeps AI rate limits happy). */
export async function gradePending(examId: string, limit = 6, parallel = 2) {
  const todo = await db.attempt.findMany({
    where: { examId, score: null, status: { in: ["submitted", "disqualified"] } },
    orderBy: { submittedAt: "asc" }, take: limit, select: { id: true },
  });
  let ok = 0;
  const errors: string[] = [];
  for (let i = 0; i < todo.length; i += parallel) {
    await Promise.all(todo.slice(i, i + parallel).map(async (t) => {
      const r = await gradeIfUnclaimed(t.id);
      if (r.ok) ok++; else if (!/already/.test(r.error)) errors.push(r.error);
    }));
  }
  return { graded: ok, failed: errors.length, firstError: errors[0] };
}

/** Teacher pressed "Grade all ungraded": every pending paper, 3 at a time. */
export async function gradeAllUngraded(examId: string) {
  return gradePending(examId, 5000, 3);
}
