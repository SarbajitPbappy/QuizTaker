import { z } from "zod";
import { ok, fail, handle } from "@/lib/api";
import { db } from "@/lib/db";
import { getStudent } from "@/lib/auth";
import { deadlineOf, gradeAndSave } from "@/lib/attempts";
import { Question } from "@/lib/ai";

export const maxDuration = 300;

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const st = await getStudent();
    if (!st) return fail("Session ended", 401);
    const { id } = await params;
    const a = await db.attempt.findUnique({ where: { id }, include: { exam: true } });
    if (!a || a.studentId !== st.id) return fail("Not found", 404);
    if (a.status !== "in_progress") return ok({ status: a.status });
    const late = Date.now() > deadlineOf(a.startedAt!, a.exam.durationMin) + 20_000;
    const body = z.object({ answers: z.record(z.string(), z.string().max(20000)).optional() }).parse(await req.json().catch(() => ({})));
    const data: any = { status: "submitted", submittedAt: new Date() };
    if (body.answers && !late) { // after the deadline only the last autosaved answers count
      const ids = new Set((JSON.parse(a.questionsJson) as Question[]).map((q) => q.id));
      data.answersJson = JSON.stringify(Object.fromEntries(Object.entries(body.answers).filter(([k]) => ids.has(k))));
    }
    await db.attempt.update({ where: { id }, data });
    await gradeAndSave(id); // failure is recorded on the attempt; admin can re-grade
    return ok({ status: "submitted" });
  } catch (e) { return handle(e); }
}
