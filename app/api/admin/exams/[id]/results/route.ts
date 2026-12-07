import { after } from "next/server";
import { guard, ok, fail } from "@/lib/api";
import { db } from "@/lib/db";
import { examFor } from "@/lib/access";
import { sweepExpired, gradePending } from "@/lib/attempts";

export const maxDuration = 120;

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard();
  if (g.err) return g.err;
  const { id } = await params;
  if (!(await examFor(g.admin, id))) return fail("Exam not found", 404);
  await sweepExpired(id);
  after(() => gradePending(id, 6).catch(() => {})); // self-healing: ungraded papers (AI was busy/down) are retried in the background
  const attempts = await db.attempt.findMany({
    where: { examId: id },
    include: { student: { select: { studentId: true, name: true } } },
    orderBy: { student: { studentId: "asc" } },
  });
  return ok({
    attempts: attempts.map((a) => ({
      id: a.id, studentId: a.student.studentId, name: a.student.name, status: a.status,
      score: a.score, strikes: a.strikes, startedAt: a.startedAt, submittedAt: a.submittedAt, feedback: a.feedback,
    })),
  });
}
