import { z } from "zod";
import { requireAdmin, ok, fail, handle } from "@/lib/api";
import { db } from "@/lib/db";
import { isAllowedEmail, normEmail, EMAIL_RULE } from "@/lib/email";
import { onEmailChanged } from "@/lib/invites";

export async function GET() {
  const d = await requireAdmin(); if (d) return d;
  const students = await db.student.findMany({ orderBy: { studentId: "asc" }, select: { id: true, studentId: true, name: true, email: true } });
  return ok({ students });
}

/** Add a single student (email optional: the student can register it at first login). */
export async function POST(req: Request) {
  const d = await requireAdmin(); if (d) return d;
  try {
    const b = z.object({ studentId: z.string().trim().min(1).max(64), name: z.string().trim().min(1).max(120), email: z.string().optional() }).parse(await req.json());
    const email = b.email?.trim() ? normEmail(b.email) : null;
    if (email && !isAllowedEmail(email)) return fail(EMAIL_RULE);
    if (await db.student.findUnique({ where: { studentId: b.studentId } })) return fail("A student with this ID already exists");
    if (email && (await db.student.findFirst({ where: { email } }))) return fail("That email already belongs to another student");
    const s = await db.student.create({ data: { studentId: b.studentId, name: b.name, email } });
    if (email) await onEmailChanged(s.id);
    return ok({ id: s.id });
  } catch (e) { return handle(e); }
}
