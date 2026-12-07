import { z } from "zod";
import { guard, ok, fail, handle } from "@/lib/api";
import { db } from "@/lib/db";
import { isAllowedEmail, normEmail, EMAIL_RULE } from "@/lib/email";
import { onEmailChanged } from "@/lib/invites";
import { audit } from "@/lib/audit";
import { studentScope, linkToRoster, sameName } from "@/lib/access";

const PAGE = 50;

/** Searchable, paged list of the caller's OWN students (super admins see everyone). */
export async function GET(req: Request) {
  const g = await guard();
  if (g.err) return g.err;
  const u = new URL(req.url);
  const q = (u.searchParams.get("q") ?? "").trim();
  const page = Math.max(1, Number(u.searchParams.get("page") ?? 1));
  const search = q ? { OR: [{ studentId: { contains: q } }, { name: { contains: q, mode: "insensitive" as const } }, { email: { contains: q, mode: "insensitive" as const } }] } : {};
  const where = { AND: [studentScope(g.admin), search] };
  const [students, total] = await Promise.all([
    db.student.findMany({ where, orderBy: { studentId: "asc" }, skip: (page - 1) * PAGE, take: PAGE, select: { id: true, studentId: true, name: true, email: true } }),
    db.student.count({ where }),
  ]);
  return ok({ students, total, page, pageSize: PAGE });
}

/** Add a single student to the caller's list (email optional: the student can register it at first login). */
export async function POST(req: Request) {
  const g = await guard();
  if (g.err) return g.err;
  try {
    const b = z.object({ studentId: z.string().trim().min(1).max(64), name: z.string().trim().min(1).max(120), email: z.string().optional() }).parse(await req.json());
    const existing = await db.student.findUnique({ where: { studentId: b.studentId } });
    if (existing) {
      const mine = g.admin.role === "super" || !!(await db.rosterEntry.findUnique({ where: { adminId_studentId: { adminId: g.admin.id, studentId: existing.id } } }));
      if (mine) return fail("This student is already on your list");
      // Linking an existing student needs the right name, so IDs cannot be guessed to read other teachers' students.
      if (!sameName(existing.name, b.name)) return fail("This ID is already used by a different student");
      await linkToRoster(g.admin.id, [existing.id]);
      await audit(g.admin, "student_linked", b.studentId);
      return ok({ id: existing.id, linked: true });
    }
    const email = b.email?.trim() ? normEmail(b.email) : null;
    if (email && !isAllowedEmail(email)) return fail(EMAIL_RULE);
    if (email && (await db.student.findFirst({ where: { email } }))) return fail("That email is already registered");
    const s = await db.student.create({ data: { studentId: b.studentId, name: b.name, email } });
    await linkToRoster(g.admin.id, [s.id]);
    if (email) await onEmailChanged(s.id);
    await audit(g.admin, "student_added", b.studentId);
    return ok({ id: s.id });
  } catch (e) { return handle(e); }
}
