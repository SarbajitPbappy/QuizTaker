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

/** Prisma filter: the students an admin may see. Teachers only their own list; super admins everyone. */
export const studentScope = (admin: AdminUser) =>
  admin.role === "super" ? {} : { rosterEntries: { some: { adminId: admin.id } } };

/** Puts students on an admin's own list, optionally in a named section (re-linking moves them to the new section). */
export async function linkToRoster(adminId: string, studentIds: string[], section?: string | null) {
  if (!studentIds.length) return;
  await db.rosterEntry.createMany({ data: studentIds.map((studentId) => ({ adminId, studentId, section: section ?? null })), skipDuplicates: true });
  if (section) await db.rosterEntry.updateMany({ where: { adminId, studentId: { in: studentIds } }, data: { section } });
}

/** Section labels are free text typed by teachers: trim, collapse spaces, cap the length. Empty means "no section". */
export const cleanSection = (s: unknown): string | null => {
  const v = String(s ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
  return v || null;
};

/** True when another TEACHER also has this student on their list (then only a super admin may edit the shared record). */
export async function sharedWithOtherTeacher(studentDbId: string, adminId: string) {
  return (await db.rosterEntry.count({ where: { studentId: studentDbId, adminId: { not: adminId }, admin: { role: "teacher" } } })) > 0;
}

/** Names match ignoring case and extra spaces. Used so an ID can't be linked (and its owner revealed) by guessing. */
export const sameName = (a: string, b: string) => a.trim().replace(/\s+/g, " ").toLowerCase() === b.trim().replace(/\s+/g, " ").toLowerCase();
