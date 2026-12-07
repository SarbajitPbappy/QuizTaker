import { z } from "zod";
import { guard, ok, fail, handle } from "@/lib/api";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { encryptSecret } from "@/lib/secrets";
import { teacherTransport } from "@/lib/mail";
import { rateLimit } from "@/lib/ratelimit";

/** Plain-language reason for a failed mailbox login. */
function explain(e: any): string {
  const msg = String(e?.message ?? e);
  if (e?.code === "EAUTH" || /535|534|Invalid login|Username and Password not accepted|authentication/i.test(msg))
    return "The mail server rejected the login. Use an APP PASSWORD, not your normal password: in your Google account turn on 2-Step Verification, then Security → App passwords, create one for \"QuizTaker\" and paste its 16 letters here.";
  if (/ECONNREFUSED|ENOTFOUND|ETIMEDOUT|ECONNECTION/i.test(msg) || e?.code === "ECONNECTION" || e?.code === "ESOCKET") return "Could not reach the mail server. Try again in a minute.";
  return "Could not send the test email: " + msg.slice(0, 160);
}

/**
 * A teacher connects their OWN mailbox so students' exam links and login PINs are sent from the teacher's own address.
 * The password is tested first (a real test email is sent to the teacher) and only then stored, encrypted. It is never returned.
 */
export async function PUT(req: Request) {
  const g = await guard();
  if (g.err) return g.err;
  if (g.admin.role !== "teacher") return fail("Only teachers send student emails. Super admins supervise.", 403);
  if (!process.env.SMTP_HOST) return fail("The site has no mail server configured yet (SMTP_HOST). Ask the super admin to set it up first.", 400);
  try {
    const { password } = z.object({ password: z.string().min(6).max(200) }).parse(await req.json());
    if (!(await rateLimit("mailpw:" + g.admin.id, 6, 15 * 60_000))) return fail("Too many attempts. Try again in a few minutes.", 429);
    const pass = password.replace(/\s+/g, ""); // app passwords are shown in groups; spaces are not part of them
    const t = teacherTransport(g.admin.email, pass);
    try {
      await t.sendMail({
        from: { name: g.admin.name, address: g.admin.email }, to: g.admin.email,
        subject: "QuizTaker: students will now receive exam emails from this address",
        text: `Hello ${g.admin.name},\n\nThis is a test message. Your mailbox is connected: exam links and login PINs for your students will now be sent from ${g.admin.email}.\n\nIf you did not set this up, change your mailbox password and disconnect it in QuizTaker (Account tab).\n`,
      });
    } catch (e) { return fail(explain(e), 400); }
    await db.admin.update({ where: { id: g.admin.id }, data: { mailPasswordEnc: encryptSecret(pass), mailVerifiedAt: new Date() } });
    await audit(g.admin, "mailbox_connected");
    return ok({ verifiedAt: new Date() });
  } catch (e) { return handle(e); }
}

export async function DELETE() {
  const g = await guard();
  if (g.err) return g.err;
  await db.admin.update({ where: { id: g.admin.id }, data: { mailPasswordEnc: null, mailVerifiedAt: null } });
  await audit(g.admin, "mailbox_disconnected");
  return ok();
}
