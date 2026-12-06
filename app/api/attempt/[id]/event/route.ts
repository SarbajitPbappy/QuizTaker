import { z } from "zod";
import { ok, fail, handle } from "@/lib/api";
import { db } from "@/lib/db";
import { getStudent } from "@/lib/auth";
import { gradeAndSave } from "@/lib/attempts";

// Which client-reported events count as a strike. The rest are logged for the reviewer only.
const STRIKE = new Set(["tab_hidden", "fullscreen_exit", "printscreen", "screenshot_shortcut", "devtools", "paste", "copy", "cut", "window_blur", "print"]);
const LOG_ONLY = new Set(["contextmenu", "shortcut_blocked", "paste_burst", "resize", "fullscreen_denied", "heartbeat_gap", "back_nav"]);

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const st = await getStudent();
    if (!st) return fail("Session ended", 401);
    const { id } = await params;
    const a = await db.attempt.findUnique({ where: { id }, include: { exam: true } });
    if (!a || a.studentId !== st.id) return fail("Not found", 404);
    if (a.status !== "in_progress") return ok({ status: a.status, strikes: a.strikes });
    const b = z.object({ type: z.string().max(40), detail: z.string().max(300).optional() }).parse(await req.json());
    if (!STRIKE.has(b.type) && !LOG_ONLY.has(b.type)) return fail("Unknown event");

    let strike = STRIKE.has(b.type);
    if (strike) {
      // ignore duplicate bursts (e.g. blur+visibilitychange firing together)
      const recent = await db.event.findFirst({ where: { attemptId: id, strike: true, createdAt: { gt: new Date(Date.now() - 2500) } } });
      if (recent) strike = false;
    }
    await db.event.create({ data: { attemptId: id, type: b.type, detail: b.detail, strike } });
    let strikes = a.strikes;
    let status = a.status;
    if (strike) {
      strikes = (await db.attempt.update({ where: { id }, data: { strikes: { increment: 1 } } })).strikes;
      if (a.exam.autoDisqualify && strikes >= a.exam.maxStrikes) {
        await db.attempt.update({ where: { id }, data: { status: "disqualified", submittedAt: new Date() } });
        status = "disqualified";
        gradeAndSave(id).catch(() => {}); // still grade what exists so the teacher can review
      }
    }
    return ok({ strikes, status, maxStrikes: a.exam.maxStrikes });
  } catch (e) { return handle(e); }
}
