import { ok, fail } from "@/lib/api";
import { db } from "@/lib/db";
import { studentSession } from "@/lib/auth";
import { windowState } from "@/lib/schedule";

/** Student home: the exams they are enrolled in with their own attempt status. 2 queries. */
export async function GET() {
  const sess = await studentSession();
  if (!sess) return fail("Not logged in", 401);
  const st = await db.student.findFirst({ where: { id: sess.s, activeSession: sess.sid }, select: { id: true, studentId: true, name: true } });
  if (!st) return fail("Not logged in", 401);
  const exams = await db.exam.findMany({
    where: { status: "published", enrollments: { some: { studentId: st.id } } },
    orderBy: { createdAt: "desc" },
    select: { id: true, accessToken: true, title: true, durationMin: true, totalMarks: true, opensAt: true, closesAt: true, attempts: { where: { studentId: st.id }, select: { id: true, status: true } } },
  });
  const now = Date.now(); // the server's clock decides what is open, not the student's device
  return ok({
    student: { studentId: st.studentId, name: st.name },
    exams: exams.map((e) => ({ id: e.id, token: e.accessToken, title: e.title, durationMin: e.durationMin, totalMarks: e.totalMarks, opensAt: e.opensAt, closesAt: e.closesAt, window: windowState(e, now), opensInMs: e.opensAt ? e.opensAt.getTime() - now : null, attemptId: e.attempts[0]?.id ?? null, status: e.attempts[0]?.status ?? "not_started" })),
  });
}
