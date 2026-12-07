import { z } from "zod";
import { guard, ok, fail, handle } from "@/lib/api";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { linkToRoster, cleanSection } from "@/lib/access";

/**
 * Super admin only: move a whole section (its students, and optionally its exams) to a teacher, under a new or the same
 * section name. Also used to hand students that are on nobody's list (fromAdminId = "unassigned") to a teacher.
 * Nothing is deleted: students, attempts, photos and results stay exactly as they are.
 */
export async function POST(req: Request) {
  const g = await guard("super");
  if (g.err) return g.err;
  try {
    const b = z.object({
      fromAdminId: z.string(), fromSection: z.string().nullable().optional(),
      toAdminId: z.string(), toSection: z.string().max(80), moveExams: z.boolean().optional(),
    }).parse(await req.json());
    const toSection = cleanSection(b.toSection);
    if (!toSection) return fail("Enter the section name to move them to");
    const to = await db.admin.findUnique({ where: { id: b.toAdminId } });
    if (!to || !to.active || to.role !== "teacher") return fail("Choose an active teacher account to receive them");
    const fromSection = cleanSection(b.fromSection);

    let studentIds: string[];
    if (b.fromAdminId === "unassigned") {
      studentIds = (await db.student.findMany({ where: { rosterEntries: { none: {} } }, select: { id: true } })).map((s) => s.id);
    } else {
      studentIds = (await db.rosterEntry.findMany({ where: { adminId: b.fromAdminId, section: fromSection }, select: { studentId: true } })).map((r) => r.studentId);
    }
    await linkToRoster(to.id, studentIds, toSection);
    let removedFromSource = 0;
    if (b.fromAdminId !== "unassigned" && b.fromAdminId !== to.id)
      removedFromSource = (await db.rosterEntry.deleteMany({ where: { adminId: b.fromAdminId, studentId: { in: studentIds } } })).count;
    let examsMoved = 0;
    if (b.moveExams && b.fromAdminId !== "unassigned")
      examsMoved = (await db.exam.updateMany({ where: { ownerId: b.fromAdminId, section: fromSection }, data: { ownerId: to.id, section: toSection } })).count;
    await audit(g.admin, "section_moved", `${b.fromAdminId}:${fromSection ?? "-"} -> ${to.email}:${toSection}`, `${studentIds.length} students, ${examsMoved} exams`);
    return ok({ students: studentIds.length, removedFromSource, examsMoved });
  } catch (e) { return handle(e); }
}
