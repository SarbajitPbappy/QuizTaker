import { z } from "zod";
import { fail, ok, handle, maskEmail } from "@/lib/api";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { startStudentSession } from "@/lib/auth";
import { randomCode, hashOtp } from "@/lib/crypto";
import { sendOtpMail } from "@/lib/mail";
import { rateLimit, clientIp } from "@/lib/ratelimit";

export async function POST(req: Request) {
  try {
    const { studentId } = z.object({ studentId: z.string().trim().min(1).max(64) }).parse(await req.json());
    if (!rateLimit("login:ip:" + clientIp(req), 20, 10 * 60_000)) return fail("Too many attempts. Try again later.", 429);
    const st = await db.student.findUnique({ where: { studentId } });
    if (!st) return fail("Student ID not found. Check the ID or contact your teacher.", 404);

    const settings = await getSettings();
    if (!settings.emailEnabled || !st.email) {
      await startStudentSession(st.id); // ID-only login
      return ok({ otpRequired: false, name: st.name });
    }

    // Email verification is ON and this student has an email: send a one-time code.
    const last = await db.otp.findFirst({ where: { studentId: st.id }, orderBy: { createdAt: "desc" } });
    if (last && Date.now() - last.createdAt.getTime() < 60_000) return fail("A code was just sent. Wait a minute before requesting another.", 429);
    const code = randomCode();
    await db.otp.updateMany({ where: { studentId: st.id, used: false }, data: { used: true } });
    await db.otp.create({ data: { studentId: st.id, codeHash: hashOtp(st.id, code), expiresAt: new Date(Date.now() + 10 * 60_000) } });
    const r = await sendOtpMail(st.email, st.name, code);
    if (!r.ok) return fail("Could not send the code email. Contact your teacher.", 502);
    return ok({ otpRequired: true, emailHint: maskEmail(st.email) });
  } catch (e) { return handle(e); }
}
