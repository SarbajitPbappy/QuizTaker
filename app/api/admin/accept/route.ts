import { z } from "zod";
import { fail, ok, handle } from "@/lib/api";
import { db } from "@/lib/db";
import { setAdminCookie } from "@/lib/auth";
import { redeemToken } from "@/lib/adminTokens";
import { hashPassword, passwordProblem } from "@/lib/password";
import { rateLimit, clientIp } from "@/lib/ratelimit";
import { audit } from "@/lib/audit";

const BAD = "That code is invalid or has expired. Ask your administrator to send a new one.";

/** Redeem an emailed code (invitation or password reset) and choose a password. Logs the person in. */
export async function POST(req: Request) {
  try {
    const b = z.object({ email: z.string().trim().min(3).max(200), code: z.string().min(4).max(40), password: z.string().max(200) }).parse(await req.json());
    const email = b.email.toLowerCase();
    if (!(await rateLimit("accept:ip:" + clientIp(req), 40, 15 * 60_000)) || !(await rateLimit("accept:acct:" + email, 12, 15 * 60_000)))
      return fail("Too many attempts. Try again in 15 minutes.", 429);
    const problem = passwordProblem(b.password);
    if (problem) return fail(problem);
    const r = await redeemToken(email, b.code);
    if (!r) return fail(BAD, 400); // one message for every failure: nothing reveals which emails have accounts
    const upd = await db.admin.update({
      where: { id: r.admin.id },
      data: { passwordHash: hashPassword(b.password), acceptedAt: r.admin.acceptedAt ?? new Date(), mustChange: false, tokenVersion: { increment: 1 }, lastLoginAt: new Date() },
    });
    await setAdminCookie(upd);
    await audit({ id: upd.id, email: upd.email }, r.purpose === "invite" ? "invitation_accepted" : "password_reset");
    return ok({ admin: { id: upd.id, email: upd.email, name: upd.name, role: upd.role === "super" ? "super" : "teacher", mustChange: false } });
  } catch (e) { return handle(e); }
}
