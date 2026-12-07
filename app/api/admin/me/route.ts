import { guard, ok } from "@/lib/api";
import { db } from "@/lib/db";

export async function GET() {
  const g = await guard();
  if (g.err) return g.err;
  const m = await db.admin.findUnique({ where: { id: g.admin.id }, select: { mailVerifiedAt: true, mailPasswordEnc: true } });
  return ok({
    admin: g.admin,
    // Never returns the password itself: only whether one is saved and when it last passed a test.
    mail: { connected: !!m?.mailPasswordEnc, verifiedAt: m?.mailVerifiedAt ?? null, smtpAvailable: !!process.env.SMTP_HOST },
  });
}
