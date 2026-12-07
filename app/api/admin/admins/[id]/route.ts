import { z } from "zod";
import { guard, ok, fail, handle } from "@/lib/api";
import { db } from "@/lib/db";
import { hashPassword, randomPassword } from "@/lib/password";
import { audit } from "@/lib/audit";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Ctx) {
  const g = await guard("super");
  if (g.err) return g.err;
  try {
    const { id } = await params;
    const b = z.object({ active: z.boolean().optional(), role: z.enum(["teacher", "super"]).optional(), resetPassword: z.boolean().optional() }).parse(await req.json());
    const target = await db.admin.findUnique({ where: { id } });
    if (!target) return fail("Not found", 404);
    const losingSuper = target.role === "super" && (b.active === false || b.role === "teacher");
    if (losingSuper) {
      if (target.id === g.admin.id) return fail("You cannot remove your own super-admin access");
      if ((await db.admin.count({ where: { role: "super", active: true } })) <= 1) return fail("There must be at least one active super admin");
    }
    const data: Record<string, unknown> = {};
    if (b.active !== undefined) { data.active = b.active; data.tokenVersion = { increment: 1 }; } // deactivating also ends their sessions
    if (b.role) data.role = b.role;
    let tempPassword: string | undefined;
    if (b.resetPassword) {
      tempPassword = randomPassword();
      Object.assign(data, { passwordHash: hashPassword(tempPassword), mustChange: true, tokenVersion: { increment: 1 } });
    }
    await db.admin.update({ where: { id }, data });
    await audit(g.admin, "admin_updated", target.email, JSON.stringify({ ...b, resetPassword: !!b.resetPassword }));
    return ok({ tempPassword });
  } catch (e) { return handle(e); }
}
