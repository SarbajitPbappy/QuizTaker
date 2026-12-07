import { db } from "./db";
import type { AdminUser } from "./auth";

/** An exam the admin may manage: teachers only their own, super admins every exam. */
export async function examFor(admin: AdminUser, examId: string) {
  const exam = await db.exam.findUnique({ where: { id: examId } });
  if (!exam) return null;
  if (admin.role !== "super" && exam.ownerId !== admin.id) return null;
  return exam;
}

/** An attempt belonging to an exam the admin may manage. */
export async function attemptFor(admin: AdminUser, attemptId: string) {
  const a = await db.attempt.findUnique({ where: { id: attemptId }, include: { exam: true, student: true } });
  if (!a) return null;
  if (admin.role !== "super" && a.exam.ownerId !== admin.id) return null;
  return a;
}
