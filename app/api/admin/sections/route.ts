import { z } from "zod";
import { guard, ok, fail, handle } from "@/lib/api";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { cleanSection } from "@/lib/access";

/**
 * The sections overview: one row per (teacher, section) with how many students and exams it has.
 * Teachers see their own sections; super admins see every teacher's, plus how many students are on nobody's list.
 */
export async function GET() {
  const g = await guard();
  if (g.err) return g.err;
  const isSuper = g.admin.role === "super";
  const [students, exams, unassigned] = await Promise.all([
    db.rosterEntry.groupBy({ by: ["adminId", "section"], where: isSuper ? {} : { adminId: g.admin.id }, _count: { _all: true } }),
    db.exam.groupBy({ by: ["ownerId", "section"], where: isSuper ? {} : { ownerId: g.admin.id }, _count: { _all: true } }),
    isSuper ? db.student.count({ where: { rosterEntries: { none: {} } } }) : Promise.resolve(0),
  ]);
  const rows = new Map<string, { adminId: string; section: string | null; students: number; exams: number }>();
  const key = (a: string | null, s: string | null) => `${a ?? ""}\u0000${s ?? ""}`;
  for (const r of students) rows.set(key(r.adminId, r.section), { adminId: r.adminId, section: r.section, students: r._count._all, exams: 0 });
  for (const r of exams) {
    const k = key(r.ownerId, r.section);
    const row = rows.get(k) ?? { adminId: r.ownerId ?? "", section: r.section, students: 0, exams: 0 };
    row.exams = r._count._all; rows.set(k, row);
  }
  const admins = await db.admin.findMany({ where: { id: { in: [...new Set([...rows.values()].map((r) => r.adminId).filter(Boolean))] } }, select: { id: true, name: true, role: true } });
  const nameOf = new Map(admins.map((a) => [a.id, a]));
  const list = [...rows.values()]
    .map((r) => ({ ...r, teacher: nameOf.get(r.adminId)?.name ?? "(no owner)", teacherRole: nameOf.get(r.adminId)?.role ?? null }))
    .sort((a, b) => a.teacher.localeCompare(b.teacher) || (a.section ?? "").localeCompare(b.section ?? ""));
  return ok({ sections: list, unassigned });
}

/**
 * Delete a section: its students are taken off that teacher's list. The students themselves, their attempts and results
 * are NOT deleted (a student left on nobody's list shows up for the super admin under "No teacher").
 * Refused while the section still has exams (delete or move the exams first). The section name must be typed to confirm.
 * Teachers can delete their own sections; super admins any teacher's (pass adminId).
 */
export async function DELETE(req: Request) {
  const g = await guard();
  if (g.err) return g.err;
  try {
    const b = z.object({ adminId: z.string().optional(), section: z.string().max(80), confirm: z.string() }).parse(await req.json());
    const adminId = g.admin.role === "super" ? b.adminId : g.admin.id;
    if (!adminId) return fail("Choose whose section this is");
    const section = b.section === "__none__" ? null : cleanSection(b.section);
    if (b.section !== "__none__" && !section) return fail("Choose a section");
    const label = section ?? "(no section)";
    if (b.confirm.trim() !== label) return fail(`Type the section name exactly (${label}) to confirm`);
    const exams = await db.exam.count({ where: { ownerId: adminId, section } });
    if (exams) return fail(`Section ${label} still has ${exams} exam(s). Delete them or move the section first. Nothing was changed.`, 409);
    const removed = await db.rosterEntry.deleteMany({ where: { adminId, section } });
    await audit(g.admin, "section_deleted", `${adminId}:${label}`, `${removed.count} student(s) taken off the list`);
    return ok({ removed: removed.count });
  } catch (e) { return handle(e); }
}
