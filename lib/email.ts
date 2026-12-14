/** The university's domain. Students are asked for this address first, but any personal address works too. */
export const UNIVERSITY_DOMAIN = (process.env.ALLOWED_EMAIL_DOMAIN || "diu.edu.bd").toLowerCase();

/**
 * Exactly one plain address. Spaces, commas, semicolons, quotes and angle brackets are refused, so a
 * typed value can never turn into several recipients or a different one when the mail is sent.
 */
export function isValidEmail(e: string): boolean {
  const v = e.trim().toLowerCase();
  return v.length <= 254 && /^[a-z0-9!#$%&'*+/=?^_`{|}~.-]+@([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(v);
}
export function isUniversityEmail(e: string): boolean {
  const host = e.trim().toLowerCase().split("@")[1] ?? "";
  return host === UNIVERSITY_DOMAIN || host.endsWith("." + UNIVERSITY_DOMAIN);
}
export const normEmail = (e: string) => e.trim().toLowerCase();
export const EMAIL_RULE = "Enter one valid email address, for example name@gmail.com";
