import { ok, fail } from "@/lib/api";
import { db } from "@/lib/db";
import { getStudent } from "@/lib/auth";

export async function GET() {
  const st = await getStudent();
  if (!st) return fail("Not logged in", 401);
  const exams = await db.exam.findMany({ where: { status: "published", enrollments: { some: { studentId: st.id } } }, orderBy: { createdAt: "desc" } });
  const attempts = await db.attempt.findMany({ where: { studentId: st.id, examId: { in: exams.map((e) => e.id) } } });
  return ok({
    student: { studentId: st.studentId, name: st.name },
    exams: exams.map((e) => {
      const a = attempts.find((x) => x.examId === e.id);
      return { id: e.id, token: e.accessToken, title: e.title, durationMin: e.durationMin, totalMarks: e.totalMarks, attemptId: a?.id ?? null, status: a?.status ?? "not_started" };
    }),
  });
}
