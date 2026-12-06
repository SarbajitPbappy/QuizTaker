export const ALLOWED_EMAIL_DOMAIN = (process.env.ALLOWED_EMAIL_DOMAIN || "diu.edu.bd").toLowerCase();

/** Student emails must end with @diu.edu.bd (configurable via ALLOWED_EMAIL_DOMAIN). */
export function isAllowedEmail(e: string): boolean {
  return /^[^\s@]+@[^\s@]+$/.test(e) && e.toLowerCase().endsWith("@" + ALLOWED_EMAIL_DOMAIN);
}
export const normEmail = (e: string) => e.trim().toLowerCase();
export const EMAIL_RULE = `Email must end with @${ALLOWED_EMAIL_DOMAIN}`;
