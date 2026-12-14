import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { ok, fail, handle } from "@/lib/api";
import { db } from "@/lib/db";
import { loadAttempt } from "@/lib/studentAttempt";
import { deadlineOf } from "@/lib/schedule";
import { stripSecrets, Question } from "@/lib/ai";

type Ctx = { params: Promise<{ id: string }> };

// Gaps longer than this between two heartbeats are written to the teacher's timeline.
const OFFLINE_GAP_MS = 45_000;
const CAMERA_SILENT_MS = 180_000;

/** Opening / refreshing the exam page: 1 database query. */
export async function GET(_: Request, { params }: Ctx) {
  const { err, a } = await loadAttempt((await params).id);
  if (err) return err;
  const finished = ["submitted", "graded", "disqualified"].includes(a.status);
  if (!a.startedAt && !finished) return fail("Exam not started", 400);
  const images = await db.answerImage.findMany({ where: { attemptId: a.id }, orderBy: { createdAt: "asc" }, select: { id: true, questionId: true, source: true } });
  const remainingSec = a.startedAt ? Math.max(0, Math.floor((deadlineOf(a.startedAt, a.exam.durationMin, a.exam.closesAt) - Date.now()) / 1000)) : 0;
  return ok({
    title: a.exam.title, status: a.status, remainingSec, strikes: a.strikes, maxStrikes: a.exam.maxStrikes,
    autoDisqualify: a.exam.autoDisqualify, requireCamera: a.exam.requireCamera, allowGallery: a.exam.allowGallery, images, student: a.student,
    questions: finished ? [] : stripSecrets(JSON.parse(a.questionsJson) as Question[]),
    answers: JSON.parse(a.answersJson),
  });
}

/**
 * Heartbeat + autosave, called every few seconds by every student during an exam.
 * Costs exactly 2 database queries (load, update). Answers are only written when they changed.
 */
export async function PUT(req: Request, { params }: Ctx) {
  try {
    const { err, a } = await loadAttempt((await params).id);
    if (err) return err;
    // Tell the page the real state (e.g. disqualified / submitted) instead of an error, so it can react immediately
    if (a.status !== "in_progress") return ok({ status: a.status, strikes: a.strikes, remainingSec: 0 });
    const now = Date.now();
    const remaining = deadlineOf(a.startedAt!, a.exam.durationMin, a.exam.closesAt) - now;
    if (remaining < -20_000) return fail("Time is up", 403);

    const body = z.object({ answers: z.record(z.string(), z.string().max(20000)).optional() }).parse(await req.json().catch(() => ({})));
    const data: Prisma.AttemptUpdateInput = { lastSeenAt: new Date(now) };
    const events: { type: string; detail: string }[] = [];

    // Integrity signals, all decided from columns we already loaded (no extra queries):
    const ip = req.headers.get("x-real-ip") || req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
    if (!a.lastIp) data.lastIp = ip;
    else if (a.lastIp !== ip) { events.push({ type: "ip_changed", detail: `${a.lastIp} -> ${ip}` }); data.lastIp = ip; }
    if (a.lastSeenAt && now - a.lastSeenAt.getTime() > OFFLINE_GAP_MS)
      events.push({ type: "offline_gap", detail: `${Math.round((now - a.lastSeenAt.getTime()) / 1000)}s without contact` });
    if (a.exam.requireCamera && a.startedAt && now - a.startedAt.getTime() > 150_000) {
      const lastPhoto = (a.lastSnapshotAt ?? a.startedAt).getTime();
      if (now - lastPhoto > CAMERA_SILENT_MS && (!a.lastCameraWarnAt || now - a.lastCameraWarnAt.getTime() > CAMERA_SILENT_MS)) {
        events.push({ type: "camera_silent", detail: "no webcam photo received for 3+ minutes" });
        data.lastCameraWarnAt = new Date(now);
      }
    }

    if (body.answers) {
      const ids = new Set((JSON.parse(a.questionsJson) as Question[]).map((q) => q.id));
      const json = JSON.stringify(Object.fromEntries(Object.entries(body.answers).filter(([k]) => ids.has(k))));
      if (json !== a.answersJson) data.answersJson = json;
    }

    const upd = await db.attempt.update({ where: { id: a.id }, data, select: { strikes: true, status: true } });
    if (events.length) await db.event.createMany({ data: events.map((e) => ({ attemptId: a.id, ...e })) });
    return ok({ remainingSec: Math.max(0, Math.floor(remaining / 1000)), strikes: upd.strikes, status: upd.status });
  } catch (e) { return handle(e); }
}
