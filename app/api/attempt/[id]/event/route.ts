import { z } from "zod";
import { after } from "next/server";
import { ok, fail, handle } from "@/lib/api";
import { db } from "@/lib/db";
import { loadAttempt } from "@/lib/studentAttempt";
import { gradeIfUnclaimed } from "@/lib/attempts";
import { autoDqReason } from "@/lib/dq";

// Which client-reported events count as a strike. The rest are logged for the reviewer only.
const STRIKE = new Set(["tab_hidden", "fullscreen_exit", "printscreen", "screenshot_shortcut", "devtools", "paste", "copy", "cut", "window_blur", "print", "multi_monitor", "camera_off", "camera_blocked"]);
const LOG_ONLY = new Set(["contextmenu", "shortcut_blocked", "paste_burst", "resize", "fullscreen_denied", "heartbeat_gap", "back_nav", "mouse_left", "session_start", "second_tab", "no_face", "multiple_faces", "camera_denied"]);

export const maxDuration = 120;

/** Proctoring event from the exam page: 2 queries for a log-only event, 3 for a counted violation. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { err, a } = await loadAttempt((await params).id);
    if (err) return err;
    const id = a.id;
    if (a.status !== "in_progress") return ok({ status: a.status, strikes: a.strikes });
    const b = z.object({ type: z.string().max(40), detail: z.string().max(300).optional() }).parse(await req.json());
    if (!STRIKE.has(b.type) && !LOG_ONLY.has(b.type)) return fail("Unknown event");

    // Count a strike atomically in one statement: at most one per 2.5 s, even if several reports arrive at the
    // same instant (keydown + keyup of one PrintScreen press, blur + visibilitychange...). Returns the new total.
    let strike = false;
    let strikes = a.strikes;
    if (STRIKE.has(b.type)) {
      const rows = await db.$queryRaw<{ strikes: number }[]>`
        UPDATE "Attempt" SET "lastStrikeAt" = (NOW() AT TIME ZONE 'UTC'), "strikes" = "strikes" + 1
        WHERE "id" = ${id} AND "status" = 'in_progress'
          AND ("lastStrikeAt" IS NULL OR "lastStrikeAt" < (NOW() AT TIME ZONE 'UTC') - INTERVAL '2.5 seconds')
        RETURNING "strikes"`;
      if (rows.length === 1) { strike = true; strikes = rows[0].strikes; }
    }
    await db.event.create({ data: { attemptId: id, type: b.type, detail: b.detail, strike } });

    let status = a.status;
    if (strike && a.exam.autoDisqualify && strikes >= a.exam.maxStrikes) {
      const counted = await db.event.findMany({ where: { attemptId: id, strike: true }, select: { type: true, detail: true, createdAt: true, strike: true } });
      await db.attempt.update({ where: { id }, data: { status: "disqualified", submittedAt: new Date(), dqReason: autoDqReason(a.exam.maxStrikes, counted) } });
      status = "disqualified";
      after(() => gradeIfUnclaimed(id).catch(() => {})); // still grade what exists (in the background) so the teacher can review
    }
    return ok({ strikes, status, maxStrikes: a.exam.maxStrikes });
  } catch (e) { return handle(e); }
}
