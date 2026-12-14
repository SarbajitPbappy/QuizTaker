import { z } from "zod";
import { after } from "next/server";
import { ok, handle } from "@/lib/api";
import { db } from "@/lib/db";
import { loadAttempt } from "@/lib/studentAttempt";
import { gradeIfUnclaimed } from "@/lib/attempts";
import { deadlineOf } from "@/lib/schedule";
import { Question } from "@/lib/ai";

export const maxDuration = 300; // background grading continues after the response, within this limit

/**
 * Submitting is instant: the paper is saved and the student gets "Submitted" right away.
 * AI grading then runs in the background (after the response), so 100 students finishing at the same
 * moment never wait on - or overload - the AI. Papers that fail are retried by the teacher's results page.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { err, a } = await loadAttempt((await params).id);
    if (err) return err;
    if (a.status !== "in_progress") return ok({ status: a.status });
    const late = Date.now() > deadlineOf(a.startedAt!, a.exam.durationMin, a.exam.closesAt) + 20_000;
    const body = z.object({ answers: z.record(z.string(), z.string().max(20000)).optional() }).parse(await req.json().catch(() => ({})));
    const data: { status: string; submittedAt: Date; answersJson?: string } = { status: "submitted", submittedAt: new Date() };
    if (body.answers && !late) { // after the deadline only the last autosaved answers count
      const ids = new Set((JSON.parse(a.questionsJson) as Question[]).map((q) => q.id));
      data.answersJson = JSON.stringify(Object.fromEntries(Object.entries(body.answers).filter(([k]) => ids.has(k))));
    }
    await db.attempt.update({ where: { id: a.id }, data });
    after(() => gradeIfUnclaimed(a.id).catch((e) => console.error("background grading failed", e)));
    return ok({ status: "submitted" });
  } catch (e) { return handle(e); }
}
