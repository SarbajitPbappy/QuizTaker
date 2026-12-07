/** Configuration problems to show to super admins (names only, never values). */
export function configWarnings(): { level: "error" | "warn"; text: string }[] {
  const w: { level: "error" | "warn"; text: string }[] = [];
  const e = process.env;
  if (!e.SESSION_SECRET || e.SESSION_SECRET.length < 32) w.push({ level: "error", text: "SESSION_SECRET is missing or shorter than 32 characters." });
  if (!e.DIRECT_URL) w.push({ level: "warn", text: "DIRECT_URL is not set (needed for database migrations)." });
  if (!e.GEMINI_API_KEY && !e.GOOGLE_API_KEY) w.push({ level: "error", text: "GEMINI_API_KEY is not set: papers cannot be generated or graded." });
  if (!e.SMTP_HOST || !e.SMTP_PASS) w.push({ level: "warn", text: "SMTP is not configured: PINs and invites are not delivered." });
  if (!e.APP_URL) w.push({ level: "warn", text: "APP_URL is not set: exam links in emails will point to localhost." });
  if (!e.CRON_SECRET) w.push({ level: "warn", text: "CRON_SECRET is not set: the daily cleanup job is disabled." });
  return w;
}
