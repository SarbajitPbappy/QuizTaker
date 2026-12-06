import { z } from "zod";
import { requireAdmin, ok, handle } from "@/lib/api";
import { db } from "@/lib/db";
import { onEmailChanged } from "@/lib/invites";
import { isAllowedEmail, normEmail, EMAIL_RULE } from "@/lib/email";
import { fail } from "@/lib/api";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Ctx) {
  const d = await requireAdmin(); if (d) return d;
  try {
    const { id } = await params;
    const b = z.object({ name: z.string().min(1).optional(), email: z.string().nullable().optional() }).parse(await req.json());
    const old = await db.student.findUniqueOrThrow({ where: { id } });
    const email = b.email === undefined ? old.email : b.email ? normEmail(b.email) : null;
    if (email && !isAllowedEmail(email)) return fail(EMAIL_RULE);
    if (email && (await db.student.findFirst({ where: { email, NOT: { id } } }))) return fail("That email already belongs to another student");
    await db.student.update({ where: { id }, data: { name: b.name ?? old.name, email } });
    if (email && email !== old.email) await onEmailChanged(id); // new/changed email => exam link is sent there
    return ok();
  } catch (e) { return handle(e); }
}

export async function DELETE(_: Request, { params }: Ctx) {
  const d = await requireAdmin(); if (d) return d;
  await db.student.delete({ where: { id: (await params).id } });
  return ok();
}
