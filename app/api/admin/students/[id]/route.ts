import { z } from "zod";
import { guard, ok, fail, handle } from "@/lib/api";
import { db } from "@/lib/db";
import { onEmailChanged } from "@/lib/invites";
import { isAllowedEmail, normEmail, EMAIL_RULE } from "@/lib/email";
import { audit } from "@/lib/audit";
import { studentScope, sharedWithOtherTeacher, cleanSection } from "@/lib/access";

type Ctx = { params: Promise<{ id: string }> };

/** The student, only if the admin may see them (own list, or super admin). */
const visible = (admin: Parameters<typeof studentScope>[0], id: string) => db.student.findFirst({ where: { id, ...studentScope(admin) } });

export async function PATCH(req: Request, { params }: Ctx) {
  const g = await guard();
  if (g.err) return g.err;
  try {
    const body0 = await req.clone().json().catch(() => ({}));
    const { id } = await params;
    const old = await visible(g.admin, id);
    if (!old) return fail("Not found", 404);
    // A teacher's section label is theirs alone, so changing it is allowed even for a student shared with another teacher.
    const sec = z.object({ section: z.string().max(80) }).safeParse(body0);
    if (sec.success && g.admin.role === "teacher") {
      const section = cleanSection(sec.data.section);
      if (!section) return fail("Enter a section name");
      await db.rosterEntry.updateMany({ where: { adminId: g.admin.id, studentId: id }, data: { section } });
      await audit(g.admin, "student_section_changed", old.studentId, section);
      return ok();
    }
    if (g.admin.role !== "super" && (await sharedWithOtherTeacher(id, g.admin.id)))
      return fail("This student is also on another teacher's list. Only a super admin can edit a shared student.", 403);
    const b = z.object({ name: z.string().min(1).optional(), email: z.string().nullable().optional() }).parse(await req.json());
    const email = b.email === undefined ? old.email : b.email ? normEmail(b.email) : null;
    if (email && !isAllowedEmail(email)) return fail(EMAIL_RULE);
    if (email && (await db.student.findFirst({ where: { email, NOT: { id } } }))) return fail("That email is already registered");
    await db.student.update({ where: { id }, data: { name: b.name ?? old.name, email } });
    if (email && email !== old.email) await onEmailChanged(id); // new/changed email => exam link is sent there
    await audit(g.admin, "student_updated", old.studentId, email !== old.email ? "email changed" : undefined);
    return ok();
  } catch (e) { return handle(e); }
}

/**
 * Super admin: deletes the student everywhere (all attempts and photos).
 * Teacher: removes the student from their own list and from their own exams only; the student record stays for others.
 */
export async function DELETE(req: Request, { params }: Ctx) {
  const g = await guard();
  if (g.err) return g.err;
  const s = await visible(g.admin, (await params).id);
  if (!s) return fail("Not found", 404);
  if (g.admin.role === "super") {
    const { confirm } = await req.json().catch(() => ({ confirm: "" }));
    if (String(confirm ?? "").trim() !== s.studentId) return fail("Type the student's ID exactly to confirm: this deletes the student and all their attempts everywhere");
    await db.student.delete({ where: { id: s.id } });
    await audit(g.admin, "student_deleted", s.studentId);
    return ok();
  }
  await db.$transaction([
    db.examStudent.deleteMany({ where: { studentId: s.id, exam: { ownerId: g.admin.id } } }),
    db.rosterEntry.deleteMany({ where: { studentId: s.id, adminId: g.admin.id } }),
  ]);
  await audit(g.admin, "student_removed_from_list", s.studentId);
  return ok({ removedFromListOnly: true });
}
