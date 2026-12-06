export const ALLOWED_EMAIL_DOMAIN = (process.env.ALLOWED_EMAIL_DOMAIN || "diu.edu.bd").toLowerCase();

/** Student emails must be on the university domain (diu.edu.bd) or one of its subdomains (e.g. s.diu.edu.bd). */
export function isAllowedEmail(e: string): boolean {
  const m = e.trim().toLowerCase().match(/^[^\s@]+@([^\s@]+)$/);
  if (!m) return false;
  const host = m[1];
  return host === ALLOWED_EMAIL_DOMAIN || host.endsWith("." + ALLOWED_EMAIL_DOMAIN);
}
export const normEmail = (e: string) => e.trim().toLowerCase();
export const EMAIL_RULE = `Email must end with @${ALLOWED_EMAIL_DOMAIN} (or a subdomain such as @s.${ALLOWED_EMAIL_DOMAIN})`;
