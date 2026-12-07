import { z } from "zod";
import { after } from "next/server";
import { ok, handle, fail } from "@/lib/api";
import { db } from "@/lib/db";
import { rateLimit, clientIp } from "@/lib/ratelimit";
import { getSettings } from "@/lib/settings";
import { issueToken } from "@/lib/adminTokens";
import { sendAdminResetMail } from "@/lib/mail";
import { audit } from "@/lib/audit";

/** "Forgot password": always answers the same way, so it cannot be used to find out who has an account. */
export async function POST(req: Request) {
  try {
    const { email } = z.object({ email: z.string().trim().min(3).max(200) }).parse(await req.json());
    const e = email.toLowerCase();
    if (!(await rateLimit("forgot:ip:" + clientIp(req), 20, 3600_000)) || !(await rateLimit("forgot:acct:" + e, 3, 3600_000)))
      return fail("Too many requests. Try again in an hour.", 429);
    after(async () => {
      const a = await db.admin.findUnique({ where: { email: e } });
      if (!a || !a.active || !a.acceptedAt) return; // unknown, disabled, or never accepted the invitation (use the invitation email)
      // The current password keeps working until the code is actually used, so nobody can lock an admin out by requesting resets.
      const { code, ttlHours } = await issueToken(a.id, "reset");
      const { appUrl } = await getSettings();
      await sendAdminResetMail(a.email, a.name, code, `${appUrl}/admin?email=${encodeURIComponent(a.email)}&code=${encodeURIComponent(code)}`, ttlHours);
      await audit({ id: a.id, email: a.email }, "password_reset_requested");
    });
    return ok({ message: "If that email belongs to an admin account, a reset code has been sent." });
  } catch (e) { return handle(e); }
}
