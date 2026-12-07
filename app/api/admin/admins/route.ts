import { z } from "zod";
import { guard, ok, fail, handle } from "@/lib/api";
import { db } from "@/lib/db";
import { hashPassword, randomPassword } from "@/lib/password";
import { audit } from "@/lib/audit";

export async function GET() {
  const g = await guard("super");
  if (g.err) return g.err;
  const admins = await db.admin.findMany({
    orderBy: { createdAt: "asc" },
    select: { id: true, email: true, name: true, role: true, active: true, lastLoginAt: true, _count: { select: { exams: true } } },
  });
  return ok({ admins });
}

/** Create a teacher account with a temporary password (shown once; they must change it on first login). */
export async function POST(req: Request) {
  const g = await guard("super");
  if (g.err) return g.err;
  try {
    const b = z.object({ email: z.string().trim().email().max(200), name: z.string().trim().min(1).max(120), role: z.enum(["teacher", "super"]).default("teacher") }).parse(await req.json());
    const email = b.email.toLowerCase();
    if (await db.admin.findUnique({ where: { email } })) return fail("An admin with this email already exists");
    const temp = randomPassword();
    const a = await db.admin.create({ data: { email, name: b.name, role: b.role, passwordHash: hashPassword(temp), mustChange: true } });
    await audit(g.admin, "admin_created", email, `role=${b.role}`);
    return ok({ id: a.id, tempPassword: temp });
  } catch (e) { return handle(e); }
}
