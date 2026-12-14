import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { guard, ok, fail, handle } from "@/lib/api";
import { db } from "@/lib/db";
import { isValidEmail, isUniversityEmail, normEmail, EMAIL_RULE } from "@/lib/email";
import { onEmailChanged } from "@/lib/invites";
import { audit } from "@/lib/audit";
import { linkToRoster, sameName, cleanSection } from "@/lib/access";

const PAGE = 50;

/** Flags addresses outside the university so the teacher can check that they really belong to the student. */
const mark = <T extends { email: string | null }>(s: T) => ({ ...s, personalEmail: !!s.email && !isUniversityEmail(s.email) });

/**
 * Students, one section at a time.
 *  - Teachers: their own list. Optional ?section=... (use "__none__" for students without a section).
 *  - Super admins: must choose what to look at - ?adminId=...&section=... (a teacher's section), ?unassigned=1,
 *    or search with ?q=...  Without any of those nothing is listed (the page shows the sections overview instead).
 */
export async function GET(req: Request) {
  const g = await guard();
  if (g.err) return g.err;
  const u = new URL(req.url);
  const q = (u.searchParams.get("q") ?? "").trim();
  const page = Math.max(1, Number(u.searchParams.get("page") ?? 1));
  const sectionParam = u.searchParams.get("section");
  const adminIdParam = u.searchParams.get("adminId");
  const unassigned = u.searchParams.get("unassigned") === "1";
  const search: Prisma.StudentWhereInput = q ? { OR: [{ studentId: { contains: q } }, { name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }] } : {};
  const sectionFilter = sectionParam === null ? {} : { section: sectionParam === "__none__" ? null : sectionParam };

  if (g.admin.role === "super" && unassigned) { // students on nobody's list (e.g. created before sections existed)
    const where: Prisma.StudentWhereInput = { AND: [{ rosterEntries: { none: {} } }, search] };
    const [rows, total] = await Promise.all([
      db.student.findMany({ where, orderBy: { studentId: "asc" }, skip: (page - 1) * PAGE, take: PAGE, select: { id: true, studentId: true, name: true, email: true } }),
      db.student.count({ where }),
    ]);
    return ok({ students: rows.map((s) => ({ ...mark(s), section: null, teacher: null, adminId: null })), total, page, pageSize: PAGE });
  }

  const scope: Prisma.RosterEntryWhereInput =
    g.admin.role === "super" ? { ...(adminIdParam ? { adminId: adminIdParam } : {}), ...sectionFilter } : { adminId: g.admin.id, ...sectionFilter };
  if (g.admin.role === "super" && !adminIdParam && sectionParam === null && !q) return ok({ students: [], total: 0, page, pageSize: PAGE, requiresFilter: true });

  const where: Prisma.RosterEntryWhereInput = { ...scope, ...(q ? { student: search } : {}) };
  const [rows, total] = await Promise.all([
    db.rosterEntry.findMany({
      where, orderBy: { student: { studentId: "asc" } }, skip: (page - 1) * PAGE, take: PAGE,
      select: { section: true, adminId: true, admin: { select: { name: true } }, student: { select: { id: true, studentId: true, name: true, email: true } } },
    }),
    db.rosterEntry.count({ where }),
  ]);
  return ok({ students: rows.map((r) => ({ ...mark(r.student), section: r.section, teacher: r.admin.name, adminId: r.adminId })), total, page, pageSize: PAGE });
}

/** Add a single student to the TEACHER's own list, in a section. (Super admins supervise; they do not keep class lists.) */
export async function POST(req: Request) {
  const g = await guard();
  if (g.err) return g.err;
  if (g.admin.role === "super") return fail("Class lists belong to teachers. Ask the teacher to add students, or use Students → Sections → Move to reassign existing ones.", 403);
  try {
    const b = z.object({ studentId: z.string().trim().min(1).max(64), name: z.string().trim().min(1).max(120), email: z.string().optional(), section: z.string().max(80) }).parse(await req.json());
    const section = cleanSection(b.section);
    if (!section) return fail("Enter the section these students belong to (for example 67 B)");
    const existing = await db.student.findUnique({ where: { studentId: b.studentId } });
    if (existing) {
      const mine = await db.rosterEntry.findUnique({ where: { adminId_studentId: { adminId: g.admin.id, studentId: existing.id } } });
      if (mine) return fail("This student is already on your list");
      // Linking an existing student needs the right name, so IDs cannot be guessed to read other teachers' students.
      if (!sameName(existing.name, b.name)) return fail("This ID is already used by a different student");
      await linkToRoster(g.admin.id, [existing.id], section);
      await audit(g.admin, "student_linked", b.studentId, section);
      return ok({ id: existing.id, linked: true });
    }
    const email = b.email?.trim() ? normEmail(b.email) : null;
    if (email && !isValidEmail(email)) return fail(EMAIL_RULE);
    if (email && (await db.student.findFirst({ where: { email } }))) return fail("That email is already registered");
    const s = await db.student.create({ data: { studentId: b.studentId, name: b.name, email } });
    await linkToRoster(g.admin.id, [s.id], section);
    if (email) await onEmailChanged(s.id);
    await audit(g.admin, "student_added", b.studentId, section);
    return ok({ id: s.id });
  } catch (e) { return handle(e); }
}
