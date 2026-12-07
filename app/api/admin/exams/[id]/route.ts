import { z } from "zod";
import { guard, ok, fail, handle } from "@/lib/api";
import { db } from "@/lib/db";
import { examFor } from "@/lib/access";
import { syncInvites, sendPendingInvites } from "@/lib/invites";
import { audit } from "@/lib/audit";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_: Request, { params }: Ctx) {
  const g = await guard();
  if (g.err) return g.err;
  const { id } = await params;
  const x = await examFor(g.admin, id);
  if (!x) return fail("Exam not found", 404);
  await syncInvites(id);
  const [invites, enrolled] = await Promise.all([
    db.invite.findMany({ where: { examId: id }, include: { student: { select: { studentId: true, name: true } } } }),
    db.examStudent.count({ where: { examId: id } }),
  ]);
  const exam = {
    id: x.id, title: x.title, pattern: x.pattern, criteria: x.criteria, status: x.status, durationMin: x.durationMin, totalMarks: x.totalMarks,
    maxStrikes: x.maxStrikes, autoDisqualify: x.autoDisqualify, requireCamera: x.requireCamera, accessToken: x.accessToken,
  };
  return ok({
    exam, enrolled,
    invites: invites.map((i) => ({ id: i.id, studentId: i.student.studentId, name: i.student.name, email: i.email, state: i.state, error: i.error, sentAt: i.sentAt })),
  });
}

export async function PATCH(req: Request, { params }: Ctx) {
  const g = await guard();
  if (g.err) return g.err;
  try {
    const { id } = await params;
    if (!(await examFor(g.admin, id))) return fail("Exam not found", 404);
    const b = z.object({
      status: z.enum(["draft", "published", "closed"]).optional(),
      maxStrikes: z.number().int().min(1).max(50).optional(),
      autoDisqualify: z.boolean().optional(),
      requireCamera: z.boolean().optional(),
      durationMin: z.number().int().min(1).max(600).optional(),
    }).parse(await req.json());
    await db.exam.update({ where: { id }, data: b });
    await audit(g.admin, "exam_updated", id, JSON.stringify(b));
    let invites;
    if (b.status === "published") invites = await sendPendingInvites(id); // mails link to every enrolled student that has an email (if toggle on)
    return ok({ invites });
  } catch (e) { return handle(e); }
}

export async function DELETE(_: Request, { params }: Ctx) {
  const g = await guard();
  if (g.err) return g.err;
  const x = await examFor(g.admin, (await params).id);
  if (!x) return fail("Exam not found", 404);
  await db.exam.delete({ where: { id: x.id } });
  await audit(g.admin, "exam_deleted", x.title);
  return ok();
}
