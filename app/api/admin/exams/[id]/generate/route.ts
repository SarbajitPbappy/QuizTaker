import { requireAdmin, ok, handle } from "@/lib/api";
import { generateForStudent } from "@/lib/attempts";
import { db } from "@/lib/db";

export const maxDuration = 300;

/** Pre-generate a unique paper for every student that doesn't have one yet. */
export async function POST(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const d = await requireAdmin(); if (d) return d;
  try {
    const { id } = await params;
    const students = await db.student.findMany({ orderBy: { studentId: "asc" } });
    const existing = new Set((await db.attempt.findMany({ where: { examId: id }, select: { studentId: true } })).map((a) => a.studentId));
    const todo = students.filter((s) => !existing.has(s.id));
    let done = 0; const failures = new Map<string, number>();
    // small concurrency to respect rate limits
    for (let i = 0; i < todo.length; i += 3) {
      await Promise.all(todo.slice(i, i + 3).map(async (s) => {
        try { await generateForStudent(id, s.id); done++; } catch (e: any) { failures.set(e.message, (failures.get(e.message) ?? 0) + 1); }
      }));
      if (done === 0 && i === 0) break; // first batch all failed (e.g. no API key): stop instead of failing every student
    }
    const errors = [...failures].map(([m, n]) => `${n} student(s): ${m}`);
    return ok({ generated: done, skipped: students.length - todo.length, remaining: todo.length - done, errors });
  } catch (e) { return handle(e); }
}
