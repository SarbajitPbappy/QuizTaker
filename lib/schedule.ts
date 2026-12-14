/**
 * Optional exam window. Times are stored in UTC; `opensAt` is when students may start and
 * `closesAt` is when every attempt ends, even one that was started late. Either may be empty.
 * (No imports here so the unit tests can load it directly.)
 */

/** When a running attempt ends: its own duration, or the exam's closing time if that comes first. */
export function deadlineOf(startedAt: Date, durationMin: number, closesAt: Date | null) {
  const own = startedAt.getTime() + durationMin * 60_000;
  return closesAt ? Math.min(own, closesAt.getTime()) : own;
}

export type WindowState = "upcoming" | "open" | "ended";

export function windowState(e: { opensAt: Date | null; closesAt: Date | null }, now = Date.now()): WindowState {
  if (e.closesAt && now >= e.closesAt.getTime()) return "ended";
  if (e.opensAt && now < e.opensAt.getTime()) return "upcoming";
  return "open";
}

/** A problem with a window the teacher is saving, or null. Only a newly set closing time must be in the future. */
export function scheduleProblem(opensAt: Date | null, closesAt: Date | null, closesAtChanged: boolean, now = Date.now()): string | null {
  if (opensAt && closesAt && closesAt.getTime() <= opensAt.getTime()) return "The closing time must be after the opening time";
  if (closesAtChanged && closesAt && closesAt.getTime() <= now) return "The closing time is already in the past";
  return null;
}

/** For text written on the server (emails, error messages), where the reader's time zone is unknown. */
export function formatWhen(d: Date, timeZone = process.env.APP_TIMEZONE || "Asia/Dhaka") {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true, timeZone, timeZoneName: "short" }).format(d);
}
