import { guard, ok, fail, handle } from "@/lib/api";
import { sendPendingInvites } from "@/lib/invites";
import { examFor } from "@/lib/access";
import { db } from "@/lib/db";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard();
  if (g.err) return g.err;
  try {
    const { id } = await params;
    if (!(await examFor(g.admin, id))) return fail("Exam not found", 404);
    const body = await req.json().catch(() => ({}));
    if (body.studentId) {
      // explicit resend of one student's invite
      const st = await db.student.findUnique({ where: { studentId: String(body.studentId) } });
      if (st) await db.invite.updateMany({ where: { examId: id, studentId: st.id }, data: { state: "pending" } });
      return ok({ result: await sendPendingInvites(id, st?.id) });
    }
    return ok({ result: await sendPendingInvites(id) });
  } catch (e) { return handle(e); }
}
