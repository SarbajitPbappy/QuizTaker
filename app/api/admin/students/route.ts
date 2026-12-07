import { z } from "zod";
import { guard, ok, fail, handle } from "@/lib/api";
import { db } from "@/lib/db";
import { isAllowedEmail, normEmail, EMAIL_RULE } from "@/lib/email";
import { onEmailChanged } from "@/lib/invites";
import { audit } from "@/lib/audit";

const PAGE = 50;

/** Searchable, paged list (the roster can be thousands of students). */
export async function GET(req: Request) {
  const g = await guard();
  if (g.err) return g.err;
  const u = new URL(req.url);
  const q = (u.searchParams.get("q") ?? "").trim();
  const page = Math.max(1, Number(u.searchParams.get("page") ?? 1));
  const where = q ? { OR: [{ studentId: { contains: q } }, { name: { contains: q, mode: "insensitive" as const } }, { email: { contains: q, mode: "insensitive" as const } }] } : {};
  const [students, total] = await Promise.all([
    db.student.findMany({ where, orderBy: { studentId: "asc" }, skip: (page - 1) * PAGE, take: PAGE, select: { id: true, studentId: true, name: true, email: true } }),
    db.student.count({ where }),
  ]);
  return ok({ students, total, page, pageSize: PAGE });
}

/** Add a single student (email optional: the student can register it at first login). */
export async function POST(req: Request) {
  const g = await guard();
  if (g.err) return g.err;
  try {
    const b = z.object({ studentId: z.string().trim().min(1).max(64), name: z.string().trim().min(1).max(120), email: z.string().optional() }).parse(await req.json());
    const email = b.email?.trim() ? normEmail(b.email) : null;
    if (email && !isAllowedEmail(email)) return fail(EMAIL_RULE);
    if (await db.student.findUnique({ where: { studentId: b.studentId } })) return fail("A student with this ID already exists");
    if (email && (await db.student.findFirst({ where: { email } }))) return fail("That email already belongs to another student");
    const s = await db.student.create({ data: { studentId: b.studentId, name: b.name, email } });
    if (email) await onEmailChanged(s.id);
    await audit(g.admin, "student_added", b.studentId);
    return ok({ id: s.id });
  } catch (e) { return handle(e); }
}
