import { z } from "zod";
import { requireAdmin, ok, handle } from "@/lib/api";
import { db } from "@/lib/db";
import { syncInvites, sendPendingInvites } from "@/lib/invites";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_: Request, { params }: Ctx) {
  const d = await requireAdmin(); if (d) return d;
  const { id } = await params;
  const exam = await db.exam.findUniqueOrThrow({ where: { id }, select: { id: true, title: true, pattern: true, criteria: true, status: true, durationMin: true, totalMarks: true, maxStrikes: true, autoDisqualify: true, requireCamera: true, accessToken: true } });
  await syncInvites(id);
  const invites = await db.invite.findMany({ where: { examId: id }, include: { student: { select: { studentId: true, name: true } } } });
  return ok({ exam, invites: invites.map((i) => ({ id: i.id, studentId: i.student.studentId, name: i.student.name, email: i.email, state: i.state, error: i.error, sentAt: i.sentAt })) });
}

export async function PATCH(req: Request, { params }: Ctx) {
  const d = await requireAdmin(); if (d) return d;
  try {
    const { id } = await params;
    const b = z.object({
      status: z.enum(["draft", "published", "closed"]).optional(),
      maxStrikes: z.number().int().min(1).max(50).optional(),
      autoDisqualify: z.boolean().optional(),
      requireCamera: z.boolean().optional(),
      durationMin: z.number().int().min(1).max(600).optional(),
    }).parse(await req.json());
    await db.exam.update({ where: { id }, data: b });
    let invites;
    if (b.status === "published") invites = await sendPendingInvites(id); // mails link to every student that has an email (if toggle on)
    return ok({ invites });
  } catch (e) { return handle(e); }
}

export async function DELETE(_: Request, { params }: Ctx) {
  const d = await requireAdmin(); if (d) return d;
  await db.exam.delete({ where: { id: (await params).id } });
  return ok();
}
