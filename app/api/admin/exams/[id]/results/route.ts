import { requireAdmin, ok } from "@/lib/api";
import { db } from "@/lib/db";
import { sweepExpired } from "@/lib/attempts";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const d = await requireAdmin(); if (d) return d;
  const { id } = await params;
  await sweepExpired(id);
  const attempts = await db.attempt.findMany({
    where: { examId: id },
    include: { student: { select: { studentId: true, name: true } }, _count: { select: { events: { where: { strike: true } } } } },
    orderBy: { student: { studentId: "asc" } },
  });
  return ok({
    attempts: attempts.map((a) => ({
      id: a.id, studentId: a.student.studentId, name: a.student.name, status: a.status,
      score: a.score, strikes: a.strikes, startedAt: a.startedAt, submittedAt: a.submittedAt, feedback: a.feedback,
    })),
  });
}
