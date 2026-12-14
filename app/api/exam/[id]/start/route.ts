import { ok, fail, handle } from "@/lib/api";
import { db } from "@/lib/db";
import { getStudent } from "@/lib/auth";
import { generateForStudent } from "@/lib/attempts";
import { formatWhen, windowState } from "@/lib/schedule";

export const maxDuration = 300;

export async function POST(_: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const st = await getStudent();
    if (!st) return fail("Not logged in", 401);
    const { id } = await params;
    const exam = await db.exam.findUnique({ where: { id } });
    if (!exam || exam.status !== "published") return fail("Exam is not available", 404);
    if (!(await db.examStudent.findUnique({ where: { examId_studentId: { examId: id, studentId: st.id } } }))) return fail("You are not enrolled in this exam.", 403);
    const state = windowState(exam);
    if (state === "upcoming") return fail(`This exam opens on ${formatWhen(exam.opensAt!)}.`, 403);
    if (state === "ended") return fail(`This exam closed on ${formatWhen(exam.closesAt!)}.`, 403);
    let a = await db.attempt.findUnique({ where: { examId_studentId: { examId: id, studentId: st.id } } });
    if (!a) a = await generateForStudent(id, st.id); // fallback if admin didn't pre-generate
    if (["submitted", "graded", "disqualified"].includes(a.status)) return fail("You have already finished this exam.", 403);
    if (!a.startedAt) a = await db.attempt.update({ where: { id: a.id }, data: { startedAt: new Date(), status: "in_progress" } });
    return ok({ attemptId: a.id });
  } catch (e) { return handle(e); }
}
