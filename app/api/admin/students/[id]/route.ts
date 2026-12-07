import { z } from "zod";
import { guard, ok, fail, handle } from "@/lib/api";
import { db } from "@/lib/db";
import { onEmailChanged } from "@/lib/invites";
import { isAllowedEmail, normEmail, EMAIL_RULE } from "@/lib/email";
import { audit } from "@/lib/audit";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Ctx) {
  const g = await guard();
  if (g.err) return g.err;
  try {
    const { id } = await params;
    const b = z.object({ name: z.string().min(1).optional(), email: z.string().nullable().optional() }).parse(await req.json());
    const old = await db.student.findUniqueOrThrow({ where: { id } });
    const email = b.email === undefined ? old.email : b.email ? normEmail(b.email) : null;
    if (email && !isAllowedEmail(email)) return fail(EMAIL_RULE);
    if (email && (await db.student.findFirst({ where: { email, NOT: { id } } }))) return fail("That email already belongs to another student");
    await db.student.update({ where: { id }, data: { name: b.name ?? old.name, email } });
    if (email && email !== old.email) await onEmailChanged(id); // new/changed email => exam link is sent there
    await audit(g.admin, "student_updated", old.studentId, email !== old.email ? "email changed" : undefined);
    return ok();
  } catch (e) { return handle(e); }
}

// Removing a student wipes their attempts and photos from every teacher's exams, so only super admins may do it.
export async function DELETE(_: Request, { params }: Ctx) {
  const g = await guard("super");
  if (g.err) return g.err;
  const s = await db.student.findUnique({ where: { id: (await params).id } });
  if (!s) return fail("Not found", 404);
  await db.student.delete({ where: { id: s.id } });
  await audit(g.admin, "student_deleted", s.studentId);
  return ok();
}
