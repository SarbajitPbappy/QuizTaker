import { z } from "zod";
import { guard, ok, fail, handle } from "@/lib/api";
import { db } from "@/lib/db";
import { examFor } from "@/lib/access";
import { sendPendingInvites } from "@/lib/invites";
import { audit } from "@/lib/audit";
import { cleanSection } from "@/lib/access";
import { scheduleProblem } from "@/lib/schedule";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_: Request, { params }: Ctx) {
  const g = await guard();
  if (g.err) return g.err;
  const { id } = await params;
  const x = await examFor(g.admin, id);
  if (!x) return fail("Exam not found", 404);
  const [invites, enrolled] = await Promise.all([
    db.invite.findMany({ where: { examId: id }, include: { student: { select: { studentId: true, name: true } } } }),
    db.examStudent.count({ where: { examId: id } }),
  ]);
  const exam = {
    id: x.id, title: x.title, pattern: x.pattern, criteria: x.criteria, status: x.status, durationMin: x.durationMin, opensAt: x.opensAt, closesAt: x.closesAt, totalMarks: x.totalMarks,
    maxStrikes: x.maxStrikes, autoDisqualify: x.autoDisqualify, requireCamera: x.requireCamera, allowGallery: x.allowGallery, accessToken: x.accessToken, section: x.section, ownerId: x.ownerId,
  };
  const owner = x.ownerId ? await db.admin.findUnique({ where: { id: x.ownerId }, select: { id: true, name: true, email: true } }) : null;
  return ok({
    exam, enrolled, owner,
    invites: invites.map((i) => ({ id: i.id, studentId: i.student.studentId, name: i.student.name, email: i.email, state: i.state, error: i.error, sentAt: i.sentAt })),
  });
}

export async function PATCH(req: Request, { params }: Ctx) {
  const g = await guard();
  if (g.err) return g.err;
  try {
    const { id } = await params;
    const x = await examFor(g.admin, id);
    if (!x) return fail("Exam not found", 404);
    const b = z.object({
      status: z.enum(["draft", "published", "closed"]).optional(),
      maxStrikes: z.number().int().min(1).max(50).optional(),
      autoDisqualify: z.boolean().optional(),
      requireCamera: z.boolean().optional(),
      allowGallery: z.boolean().optional(),
      durationMin: z.number().int().min(1).max(600).optional(),
      section: z.string().max(80).optional(),
      opensAt: z.iso.datetime({ offset: true }).nullable().optional(), // null removes the limit
      closesAt: z.iso.datetime({ offset: true }).nullable().optional(),
      ownerId: z.string().optional(), // transfer to another teacher: super admins only
    }).parse(await req.json());
    const { ownerId, section, opensAt, closesAt, ...rest } = b;
    const data: Record<string, unknown> = { ...rest };
    if (opensAt !== undefined || closesAt !== undefined) {
      const open = opensAt === undefined ? x.opensAt : opensAt ? new Date(opensAt) : null;
      const close = closesAt === undefined ? x.closesAt : closesAt ? new Date(closesAt) : null;
      const problem = scheduleProblem(open, close, close?.getTime() !== x.closesAt?.getTime());
      if (problem) return fail(problem);
      Object.assign(data, { opensAt: open, closesAt: close });
    }
    if (section !== undefined) {
      const sec = cleanSection(section);
      if (!sec) return fail("Choose a section");
      const owner = x.ownerId;
      if (owner && !(await db.rosterEntry.findFirst({ where: { adminId: owner, section: sec }, select: { studentId: true } })))
        return fail(`The exam's teacher has no students in section "${sec}"`);
      data.section = sec;
    }
    if (ownerId !== undefined) {
      if (g.admin.role !== "super") return fail("Only a super admin can transfer an exam to another teacher", 403);
      const to = await db.admin.findUnique({ where: { id: ownerId } });
      if (!to || !to.active || to.role !== "teacher") return fail("Choose an active teacher account");
      data.ownerId = to.id;
    }
    await db.exam.update({ where: { id }, data });
    await audit(g.admin, "exam_updated", id, JSON.stringify(b));
    let invites;
    if (b.status === "published") invites = await sendPendingInvites(id); // mails link to every enrolled student that has an email (if toggle on)
    return ok({ invites });
  } catch (e) { return handle(e); }
}

/** Delete an exam with ALL its papers, answers, results and webcam photos. The exam's title must be typed to confirm. */
export async function DELETE(req: Request, { params }: Ctx) {
  const g = await guard();
  if (g.err) return g.err;
  const x = await examFor(g.admin, (await params).id);
  if (!x) return fail("Exam not found", 404);
  const { confirm } = await req.json().catch(() => ({ confirm: "" }));
  if (String(confirm ?? "").trim() !== x.title) return fail("Type the exam's title exactly to confirm the deletion");
  const attempts = await db.attempt.count({ where: { examId: x.id } });
  await db.exam.delete({ where: { id: x.id } });
  await audit(g.admin, "exam_deleted", x.title, `${attempts} attempt(s) deleted with it`);
  return ok({ attemptsDeleted: attempts });
}
