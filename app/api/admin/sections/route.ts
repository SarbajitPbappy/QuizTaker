import { guard, ok } from "@/lib/api";
import { db } from "@/lib/db";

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
