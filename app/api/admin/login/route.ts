import { z } from "zod";
import { fail, ok, handle } from "@/lib/api";
import { checkAdminPassword, setAdminCookie } from "@/lib/auth";
import { rateLimit, clientIp } from "@/lib/ratelimit";

export async function POST(req: Request) {
  try {
    if (!(await rateLimit("admin:" + clientIp(req), 8, 15 * 60_000))) return fail("Too many attempts. Try later.", 429);
    const { password } = z.object({ password: z.string() }).parse(await req.json());
    if (!checkAdminPassword(password)) return fail("Wrong password", 401);
    await setAdminCookie();
    return ok();
  } catch (e) { return handle(e); }
}
