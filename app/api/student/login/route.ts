import { z } from "zod";
import { fail, ok, handle, maskEmail } from "@/lib/api";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { startStudentSession } from "@/lib/auth";
import { randomCode, hashOtp } from "@/lib/crypto";
import { sendOtpMail } from "@/lib/mail";
import { responsibleTeacherId } from "@/lib/mailTeacher";
import { rateLimit, clientIp } from "@/lib/ratelimit";
import { isAllowedEmail, normEmail, EMAIL_RULE } from "@/lib/email";

/**
 * Step 1: student ID.
 *  - email toggle OFF            -> ID-only login.
 *  - ON, email already on file   -> PIN is sent to the saved email.
 *  - ON, no email yet            -> {needEmail:true}; client resubmits with `email`; PIN is sent there and
 *                                   the email is saved permanently only after the PIN is verified.
 */
export async function POST(req: Request) {
  try {
    const b = z.object({ studentId: z.string().trim().min(1).max(64), email: z.string().max(200).optional(), examToken: z.string().max(100).optional() }).parse(await req.json());
    // Many students share one campus IP, so the IP limit is generous; the real brake is per student ID.
    if (!(await rateLimit("login:ip:" + clientIp(req), 600, 10 * 60_000))) return fail("Too many attempts from this network. Try again in a few minutes.", 429);
    if (!(await rateLimit("login:id:" + b.studentId, 15, 10 * 60_000))) return fail("Too many attempts for this ID. Try again in a few minutes.", 429);
    const st = await db.student.findUnique({ where: { studentId: b.studentId } });
    if (!st) return fail("Student ID not found. Check the ID or contact your teacher.", 404);

    const settings = await getSettings();
    if (!settings.emailEnabled) {
      await startStudentSession(st.id);
      return ok({ otpRequired: false, name: st.name });
    }

    let target = st.email;
    if (!target) {
      if (!b.email) return ok({ needEmail: true });
      const email = normEmail(b.email);
      if (!isAllowedEmail(email)) return fail(EMAIL_RULE);
      const taken = await db.student.findFirst({ where: { email, NOT: { id: st.id } } });
      if (taken) return fail("This email is already registered to another student.");
      target = email;
    }

    const last = await db.otp.findFirst({ where: { studentId: st.id }, orderBy: { createdAt: "desc" } });
    if (last && Date.now() - last.createdAt.getTime() < 60_000) return fail("A PIN was just sent. Wait a minute before requesting another.", 429);
    const code = randomCode();
    await db.otp.updateMany({ where: { studentId: st.id, used: false }, data: { used: true } });
    await db.otp.create({ data: { studentId: st.id, email: target, codeHash: hashOtp(st.id, code), expiresAt: new Date(Date.now() + 10 * 60_000) } });
    const r = await sendOtpMail(target, st.name, code, { teacherId: await responsibleTeacherId(st.id, b.examToken) }); // sent as the responsible teacher
    if (!r.ok) return fail("Could not send the PIN email. Check the address or contact your teacher.", 502);
    return ok({ otpRequired: true, emailHint: maskEmail(target), firstTime: !st.email });
  } catch (e) { return handle(e); }
}
