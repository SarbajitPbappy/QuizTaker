import { z } from "zod";
import { ok, fail, handle } from "@/lib/api";
import { db } from "@/lib/db";
import { getStudent } from "@/lib/auth";
import { gradeAndSave } from "@/lib/attempts";
import { autoDqReason } from "@/lib/dq";

// Which client-reported events count as a strike. The rest are logged for the reviewer only.
const STRIKE = new Set(["tab_hidden", "fullscreen_exit", "printscreen", "screenshot_shortcut", "devtools", "paste", "copy", "cut", "window_blur", "print", "multi_monitor", "camera_off", "camera_blocked"]);
const LOG_ONLY = new Set(["contextmenu", "shortcut_blocked", "paste_burst", "resize", "fullscreen_denied", "heartbeat_gap", "back_nav", "mouse_left", "session_start", "second_tab", "no_face", "multiple_faces", "camera_denied"]);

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

    // Count a strike atomically: at most one per 2.5 s, even if several reports arrive at the same instant
    // (e.g. keydown + keyup of one PrintScreen press, or blur + visibilitychange).
    let strike = false;
    if (STRIKE.has(b.type)) {
      const now = new Date();
      const claimed = await db.attempt.updateMany({
        where: { id, OR: [{ lastStrikeAt: null }, { lastStrikeAt: { lt: new Date(now.getTime() - 2500) } }] },
        data: { lastStrikeAt: now, strikes: { increment: 1 } },
      });
      strike = claimed.count === 1;
    }
    await db.event.create({ data: { attemptId: id, type: b.type, detail: b.detail, strike } });
    const fresh = await db.attempt.findUniqueOrThrow({ where: { id }, select: { strikes: true } });
    const strikes = fresh.strikes;
    let status = a.status;
    if (strike && a.exam.autoDisqualify && strikes >= a.exam.maxStrikes) {
      const counted = await db.event.findMany({ where: { attemptId: id, strike: true }, select: { type: true, detail: true, createdAt: true, strike: true } });
      await db.attempt.update({ where: { id }, data: { status: "disqualified", submittedAt: new Date(), dqReason: autoDqReason(a.exam.maxStrikes, counted) } });
      status = "disqualified";
      gradeAndSave(id).catch(() => {}); // still grade what exists so the teacher can review
    }
    return ok({ strikes, status, maxStrikes: a.exam.maxStrikes });
  } catch (e) { return handle(e); }
}
