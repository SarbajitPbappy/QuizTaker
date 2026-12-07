import { db } from "./db";
import { hashOtp, safeEqual } from "./crypto";
import { hashPassword, randomPassword } from "./password";
import { newAdminCode, normalizeAdminCode } from "./adminCode";

export type TokenPurpose = "invite" | "reset";

export const INVITE_TTL_HOURS = 48;
export const RESET_TTL_HOURS = 2;
const MAX_ATTEMPTS = 5;

const hashFor = (adminId: string, purpose: string, code: string) => hashOtp(`admin:${adminId}:${purpose}`, normalizeAdminCode(code));

/** A password nobody knows: used while an invitation or reset is waiting to be redeemed. */
export const unusablePasswordHash = () => hashPassword(randomPassword() + randomPassword());

/** Creates a fresh one-time code for the account. Earlier unused codes of the same kind stop working. */
export async function issueToken(adminId: string, purpose: TokenPurpose): Promise<{ code: string; ttlHours: number }> {
  const ttlHours = purpose === "invite" ? INVITE_TTL_HOURS : RESET_TTL_HOURS;
  const code = newAdminCode();
  await db.adminToken.updateMany({ where: { adminId, purpose, usedAt: null }, data: { usedAt: new Date() } });
  await db.adminToken.create({ data: { adminId, purpose, codeHash: hashFor(adminId, purpose, code), expiresAt: new Date(Date.now() + ttlHours * 3600_000) } });
  return { code, ttlHours };
}

/**
 * Checks an emailed code. Returns the admin on success (and burns the code), otherwise null.
 * Wrong guesses are counted: after 5 the code is dead and a new one must be requested.
 * Callers show one generic message for every failure, so nobody can learn which emails have accounts.
 */
export async function redeemToken(email: string, code: string) {
  const admin = await db.admin.findUnique({ where: { email: email.trim().toLowerCase() } });
  if (!admin || !admin.active) return null;
  const token = await db.adminToken.findFirst({
    where: { adminId: admin.id, usedAt: null, expiresAt: { gt: new Date() }, attempts: { lt: MAX_ATTEMPTS } },
    orderBy: { createdAt: "desc" },
  });
  if (!token) return null;
  if (!safeEqual(token.codeHash, hashFor(admin.id, token.purpose, code))) {
    await db.adminToken.update({ where: { id: token.id }, data: { attempts: { increment: 1 } } });
    return null;
  }
  await db.adminToken.update({ where: { id: token.id }, data: { usedAt: new Date() } });
  return { admin, purpose: token.purpose as TokenPurpose };
}
