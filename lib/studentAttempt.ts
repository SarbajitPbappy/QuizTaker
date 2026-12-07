import { db } from "./db";
import { fail } from "./api";
import { studentSession } from "./auth";

/**
 * Loads the logged-in student's attempt together with its exam and their name in ONE query.
 * The "is this still the student's active session" check is part of that same query, so the hot
 * exam endpoints (heartbeat, events, photos) do not need a separate login lookup.
 */
export async function loadAttempt(attemptId: string) {
  const sess = await studentSession();
  if (!sess) return { err: fail("Session ended (you may have logged in elsewhere).", 401) };
  const a = await db.attempt.findFirst({
    where: { id: attemptId, studentId: sess.s, student: { activeSession: sess.sid } },
    include: { exam: true, student: { select: { studentId: true, name: true } } },
  });
  if (a) return { a };
  // Rare path (costs one extra query): tell "session replaced by a newer login" apart from "no such attempt".
  const stillActive = await db.student.findFirst({ where: { id: sess.s, activeSession: sess.sid }, select: { id: true } });
  return { err: stillActive ? fail("Not found", 404) : fail("Session ended (you may have logged in elsewhere).", 401) };
}
