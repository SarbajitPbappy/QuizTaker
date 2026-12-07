import { z } from "zod";
import { ok, fail, handle } from "@/lib/api";
import { db } from "@/lib/db";
import { getStudent } from "@/lib/auth";
import { deadlineOf } from "@/lib/attempts";
import { stripSecrets, Question } from "@/lib/ai";

type Ctx = { params: Promise<{ id: string }> };

async function load(id: string) {
  const st = await getStudent();
  if (!st) return { err: fail("Session ended (you may have logged in elsewhere).", 401) };
  const a = await db.attempt.findUnique({ where: { id }, include: { exam: true } });
  if (!a || a.studentId !== st.id) return { err: fail("Not found", 404) };
  return { st, a };
}

export async function GET(_: Request, { params }: Ctx) {
  const { err, st, a } = await load((await params).id);
  if (err) return err;
  const finished = ["submitted", "graded", "disqualified"].includes(a!.status);
  if (!a!.startedAt && !finished) return fail("Exam not started", 400);
  const remainingSec = a!.startedAt ? Math.max(0, Math.floor((deadlineOf(a!.startedAt, a!.exam.durationMin) - Date.now()) / 1000)) : 0;
  return ok({
    title: a!.exam.title, status: a!.status, remainingSec, strikes: a!.strikes, maxStrikes: a!.exam.maxStrikes,
    autoDisqualify: a!.exam.autoDisqualify, requireCamera: a!.exam.requireCamera, student: { studentId: st!.studentId, name: st!.name },
    questions: finished ? [] : stripSecrets(JSON.parse(a!.questionsJson) as Question[]),
    answers: JSON.parse(a!.answersJson),
  });
}

export async function PUT(req: Request, { params }: Ctx) {
  try {
    const { err, a } = await load((await params).id);
    if (err) return err;
    // Tell the page the real state (e.g. disqualified / submitted) instead of an error, so it can react immediately
    if (a!.status !== "in_progress") return ok({ status: a!.status, strikes: a!.strikes, remainingSec: 0 });
    const remaining = deadlineOf(a!.startedAt!, a!.exam.durationMin) - Date.now();
    if (remaining < -20_000) return fail("Time is up", 403);
    const { answers } = z.object({ answers: z.record(z.string(), z.string().max(20000)) }).parse(await req.json());
    const ids = new Set((JSON.parse(a!.questionsJson) as Question[]).map((q) => q.id));
    const clean = Object.fromEntries(Object.entries(answers).filter(([k]) => ids.has(k)));
    // Integrity signals: network address change and long silences (offline / suspended tab)
    const ip = req.headers.get("x-real-ip") || req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
    const lastIp = await db.event.findFirst({ where: { attemptId: a!.id, type: "ip_seen" }, orderBy: { createdAt: "desc" } });
    if (!lastIp) await db.event.create({ data: { attemptId: a!.id, type: "ip_seen", detail: ip } });
    else if (lastIp.detail !== ip) {
      await db.event.create({ data: { attemptId: a!.id, type: "ip_changed", detail: `${lastIp.detail} -> ${ip}` } });
      await db.event.create({ data: { attemptId: a!.id, type: "ip_seen", detail: ip } });
    }
    if (a!.lastSeenAt && Date.now() - a!.lastSeenAt.getTime() > 45_000)
      await db.event.create({ data: { attemptId: a!.id, type: "offline_gap", detail: `${Math.round((Date.now() - a!.lastSeenAt.getTime()) / 1000)}s without contact` } });
    if (a!.exam.requireCamera && a!.startedAt && Date.now() - a!.startedAt.getTime() > 150_000) {
      // camera required but no photo for 3 minutes: log it (once per 3 minutes) for the teacher
      const lastSnap = await db.snapshot.findFirst({ where: { attemptId: a!.id }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
      if (!lastSnap || Date.now() - lastSnap.createdAt.getTime() > 180_000) {
        const lastLog = await db.event.findFirst({ where: { attemptId: a!.id, type: "camera_silent" }, orderBy: { createdAt: "desc" } });
        if (!lastLog || Date.now() - lastLog.createdAt.getTime() > 180_000)
          await db.event.create({ data: { attemptId: a!.id, type: "camera_silent", detail: "no webcam photo received for 3+ minutes" } });
      }
    }
    const upd = await db.attempt.update({ where: { id: a!.id }, data: { answersJson: JSON.stringify(clean), lastSeenAt: new Date() } });
    return ok({ remainingSec: Math.max(0, Math.floor(remaining / 1000)), strikes: upd.strikes, status: upd.status });
  } catch (e) { return handle(e); }
}
