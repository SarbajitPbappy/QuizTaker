import { z } from "zod";
import { fail, ok, handle } from "@/lib/api";
import { db } from "@/lib/db";
import { startStudentSession } from "@/lib/auth";
import { hashOtp, safeEqual } from "@/lib/crypto";

export async function POST(req: Request) {
  try {
    const { studentId, code } = z.object({ studentId: z.string().trim().min(1), code: z.string().trim().regex(/^\d{6}$/) }).parse(await req.json());
    const st = await db.student.findUnique({ where: { studentId } });
    if (!st) return fail("Invalid code", 401);
    const otp = await db.otp.findFirst({ where: { studentId: st.id, used: false }, orderBy: { createdAt: "desc" } });
    if (!otp || otp.expiresAt < new Date() || otp.attempts >= 5) return fail("Code expired or too many attempts. Request a new one.", 401);
    if (!safeEqual(otp.codeHash, hashOtp(st.id, code))) {
      await db.otp.update({ where: { id: otp.id }, data: { attempts: { increment: 1 } } });
      return fail("Invalid code", 401);
    }
    await db.otp.update({ where: { id: otp.id }, data: { used: true } });
    if (!st.email && otp.email) {
      // PIN proved ownership of the mailbox: keep the email for all future logins.
      try { await db.student.update({ where: { id: st.id }, data: { email: otp.email } }); }
      catch { return fail("This email was just registered by another student.", 409); }
    }
    await startStudentSession(st.id);
    return ok({ name: st.name });
  } catch (e) { return handle(e); }
}
