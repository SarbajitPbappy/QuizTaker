import { z } from "zod";
import { guard, ok, fail, handle } from "@/lib/api";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { sendAdminInviteMail, sendAdminResetMail } from "@/lib/mail";
import { issueToken, unusablePasswordHash } from "@/lib/adminTokens";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Ctx) {
  const g = await guard("super");
  if (g.err) return g.err;
  try {
    const { id } = await params;
    const b = z.object({ active: z.boolean().optional(), role: z.enum(["teacher", "super"]).optional(), sendCode: z.boolean().optional() }).parse(await req.json());
    const target = await db.admin.findUnique({ where: { id } });
    if (!target) return fail("Not found", 404);
    const losingSuper = target.role === "super" && (b.active === false || b.role === "teacher");
    if (losingSuper) {
      if (target.id === g.admin.id) return fail("You cannot remove your own super-admin access");
      if ((await db.admin.count({ where: { role: "super", active: true } })) <= 1) return fail("There must be at least one active super admin");
    }
    const data: Record<string, unknown> = {};
    if (b.active !== undefined) { data.active = b.active; data.tokenVersion = { increment: 1 }; } // disabling also ends their sessions
    if (b.role) data.role = b.role;

    // "Send code": a pending teacher gets a fresh invitation; an active one gets a password-reset code.
    // For a reset the old password stops working immediately (so a compromised password is shut out) and sessions end.
    let emailed: boolean | undefined; let emailError: string | undefined;
    if (b.sendCode) {
      const pending = !target.acceptedAt;
      if (!pending) Object.assign(data, { passwordHash: unusablePasswordHash(), tokenVersion: { increment: 1 }, mustChange: false });
      const { code, ttlHours } = await issueToken(target.id, pending ? "invite" : "reset");
      const appUrl = new URL(req.url).origin; // the address the super admin is on right now
      const link = `${appUrl}/admin?email=${encodeURIComponent(target.email)}&code=${encodeURIComponent(code)}`;
      const mail = pending ? await sendAdminInviteMail(target.email, target.name, g.admin.name, code, link, ttlHours) : await sendAdminResetMail(target.email, target.name, code, link, ttlHours);
      emailed = mail.ok; emailError = mail.ok ? undefined : mail.error;
    }
    if (Object.keys(data).length) await db.admin.update({ where: { id }, data });
    await audit(g.admin, "admin_updated", target.email, JSON.stringify({ ...b, ...(emailed === false ? { emailFailed: true } : {}) }));
    return ok({ emailed, emailError });
  } catch (e) { return handle(e); }
}

/**
 * Delete a teacher account. Safe by design: a teacher who still owns exams or has students on their list cannot be
 * deleted (hand those over first with Students -> Sections -> Move, or Transfer on the exam), so no data is orphaned.
 * Only teachers can be deleted; the super admin must type the teacher's email to confirm.
 */
export async function DELETE(req: Request, { params }: Ctx) {
  const g = await guard("super");
  if (g.err) return g.err;
  try {
    const { id } = await params;
    const { confirm } = z.object({ confirm: z.string() }).parse(await req.json().catch(() => ({})));
    const target = await db.admin.findUnique({ where: { id } });
    if (!target) return fail("Not found", 404);
    if (target.id === g.admin.id) return fail("You cannot delete your own account");
    if (target.role !== "teacher") return fail("Only teacher accounts can be deleted. Change a super admin to a teacher first if you really need to remove them.");
    if (confirm.trim().toLowerCase() !== target.email) return fail("Type the teacher's email exactly to confirm the deletion");
    const [exams, students] = await Promise.all([db.exam.count({ where: { ownerId: id } }), db.rosterEntry.count({ where: { adminId: id } })]);
    if (exams || students)
      return fail(`${target.name} still has ${exams} exam(s) and ${students} student(s). Move them to another teacher first (Students → Sections → Move…, or Transfer on each exam), then delete the account. Nothing is deleted until it is empty. You can also just disable the account.`, 409);
    await db.admin.delete({ where: { id } });
    await audit(g.admin, "admin_deleted", target.email);
    return ok();
  } catch (e) { return handle(e); }
}
