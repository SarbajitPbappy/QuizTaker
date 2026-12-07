import { db } from "./db";

/**
 * Which teacher a student's login PIN email should come from:
 *  1. the owner of the exam whose link the student used, if the student is enrolled in that exam;
 *  2. otherwise the single teacher whose list the student is on;
 *  3. otherwise nobody (the central mailbox is used).
 */
export async function responsibleTeacherId(studentDbId: string, examToken?: string | null): Promise<string | null> {
  if (examToken) {
    const exam = await db.exam.findUnique({ where: { accessToken: examToken }, select: { id: true, ownerId: true } });
    if (exam?.ownerId && (await db.examStudent.findUnique({ where: { examId_studentId: { examId: exam.id, studentId: studentDbId } }, select: { examId: true } }))) return exam.ownerId;
  }
  const lists = await db.rosterEntry.findMany({ where: { studentId: studentDbId, admin: { role: "teacher", active: true } }, select: { adminId: true } });
  const ids = [...new Set(lists.map((l) => l.adminId))];
  return ids.length === 1 ? ids[0] : null;
}
