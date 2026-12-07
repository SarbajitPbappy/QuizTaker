import { z } from "zod";
import { guard, ok, fail, handle } from "@/lib/api";
import { db } from "@/lib/db";
import { hashPassword, verifyPassword, passwordProblem } from "@/lib/password";
import { setAdminCookie } from "@/lib/auth";
import { audit } from "@/lib/audit";

/** Change own password. Signs out every other session of this account. */
export async function POST(req: Request) {
  const g = await guard();
  if (g.err) return g.err;
  try {
    const b = z.object({ current: z.string().max(200), next: z.string().max(200) }).parse(await req.json());
    const a = await db.admin.findUniqueOrThrow({ where: { id: g.admin.id } });
    if (!verifyPassword(b.current, a.passwordHash)) return fail("Current password is wrong", 401);
    const problem = passwordProblem(b.next);
    if (problem) return fail(problem);
    if (b.next === b.current) return fail("Choose a different password");
    const upd = await db.admin.update({ where: { id: a.id }, data: { passwordHash: hashPassword(b.next), tokenVersion: { increment: 1 }, mustChange: false } });
    await setAdminCookie(upd);
    await audit(g.admin, "password_changed");
    return ok();
  } catch (e) { return handle(e); }
}
