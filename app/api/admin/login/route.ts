import { z } from "zod";
import { fail, ok, handle } from "@/lib/api";
import { loginAdmin, setAdminCookie } from "@/lib/auth";
import { rateLimit, clientIp } from "@/lib/ratelimit";
import { audit } from "@/lib/audit";

export async function POST(req: Request) {
  try {
    const { email, password } = z.object({ email: z.string().trim().min(3).max(200), password: z.string().min(1).max(200) }).parse(await req.json());
    const e = email.toLowerCase();
    if (!(await rateLimit("admin:ip:" + clientIp(req), 20, 15 * 60_000)) || !(await rateLimit("admin:acct:" + e, 8, 15 * 60_000)))
      return fail("Too many attempts. Try again in 15 minutes.", 429);
    const r = await loginAdmin(e, password);
    if (!r) { await audit({ id: "", email: e }, "login_failed"); return fail("Wrong email or password", 401); }
    await setAdminCookie(r);
    await audit(r.user, "login");
    return ok({ admin: r.user });
  } catch (e) { return handle(e); }
}
