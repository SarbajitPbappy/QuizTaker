const LABELS: Record<string, string> = {
  tab_hidden: "Switched to another browser tab",
  window_blur: "Left the exam window",
  fullscreen_exit: "Exited full-screen mode",
  screenshot_shortcut: "Pressed a screenshot shortcut",
  printscreen: "Pressed the PrintScreen key",
  devtools: "Tried to open developer tools",
  paste: "Tried to paste text",
  copy: "Tried to copy text",
  cut: "Tried to cut text",
  print: "Tried to print the page",
  multi_monitor: "A second monitor was detected",
  camera_off: "Turned the camera off",
  camera_blocked: "Covered or blocked the camera",
};

export const describeEvent = (type: string, detail?: string | null) =>
  (LABELS[type] ?? type.replace(/_/g, " ")) + (detail && type !== "session_start" ? ` (${detail})` : "");

type Ev = { type: string; detail?: string | null; createdAt: Date | string; strike: boolean };

/** The violations that counted against the student, oldest first, as readable lines. */
export function violationList(events: Ev[]): { time: string; text: string }[] {
  return events
    .filter((e) => e.strike)
    .sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt))
    .map((e) => ({ time: new Date(e.createdAt).toISOString(), text: describeEvent(e.type, e.detail) }));
}

/** Text stored on the attempt when the system disqualifies a student automatically. */
export function autoDqReason(maxStrikes: number, events: Ev[]): string {
  const list = violationList(events);
  const last = list[list.length - 1];
  return `Automatically disqualified after reaching the limit of ${maxStrikes} violation${maxStrikes === 1 ? "" : "s"}.` + (last ? ` Last violation: ${last.text}.` : "");
}

export function manualDqReason(adminEmail: string, reason?: string): string {
  return `Disqualified by ${adminEmail}` + (reason?.trim() ? `: ${reason.trim().slice(0, 300)}` : ".");
}
