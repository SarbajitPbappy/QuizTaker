import { cookies } from "next/headers";
import { db } from "./db";
import { sign, verify, randomToken } from "./crypto";
import { hashPassword, verifyPassword } from "./password";

const ADMIN_COOKIE = "qt_admin";
const STUDENT_COOKIE = "qt_student";

export type AdminUser = { id: string; email: string; name: string; role: "super" | "teacher"; mustChange: boolean };

const toUser = (a: { id: string; email: string; name: string; role: string; mustChange: boolean }): AdminUser => ({
  id: a.id, email: a.email, name: a.name, role: a.role === "super" ? "super" : "teacher", mustChange: a.mustChange,
});

const DUMMY_HASH = hashPassword("not-a-real-password");

/** First run: create the super admin from ADMIN_EMAIL / ADMIN_PASSWORD (env) when none exists yet. */
async function ensureBootstrapAdmin() {
  if (await db.admin.count({ where: { role: "super" } })) return;
  const pw = process.env.ADMIN_PASSWORD;
  if (!pw) return;
  const email = (process.env.ADMIN_EMAIL || process.env.MAIL_FROM || "bappy.cse0640.c@diu.edu.bd").trim().toLowerCase();
  const a = await db.admin.upsert({
    where: { email },
    update: { role: "super", active: true },
    create: { email, name: "Super Admin", passwordHash: hashPassword(pw), role: "super" },
  });
  await db.exam.updateMany({ where: { ownerId: null }, data: { ownerId: a.id } }); // exams created before accounts existed
}

/** Verifies credentials. Always runs a hash so timing does not reveal whether the email exists. */
export async function loginAdmin(email: string, password: string) {
  await ensureBootstrapAdmin();
  const a = await db.admin.findUnique({ where: { email: email.trim().toLowerCase() } });
  const good = a ? verifyPassword(password, a.passwordHash) : (verifyPassword(password, DUMMY_HASH), false);
  if (!a || !good || !a.active) return null;
  await db.admin.update({ where: { id: a.id }, data: { lastLoginAt: new Date() } });
  return { id: a.id, tokenVersion: a.tokenVersion, user: toUser(a) };
}

export async function setAdminCookie(a: { id: string; tokenVersion: number }) {
  (await cookies()).set(ADMIN_COOKIE, sign({ a: a.id, v: a.tokenVersion, exp: Date.now() + 8 * 3600_000 }), {
    httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", path: "/",
  });
}

/** The logged-in admin, or null. Deactivated accounts and revoked sessions (tokenVersion) are rejected. */
export async function getAdmin(): Promise<AdminUser | null> {
  const t = (await cookies()).get(ADMIN_COOKIE)?.value;
  const data = verify<{ a: string; v: number }>(t);
  if (!data?.a) return null;
  const a = await db.admin.findUnique({ where: { id: data.a } });
  if (!a || !a.active || a.tokenVersion !== data.v) return null;
  return toUser(a);
}

export async function clearAdminCookie() {
  (await cookies()).delete(ADMIN_COOKIE);
}

export async function clearStudentCookie() {
  (await cookies()).delete(STUDENT_COOKIE);
}

/** Creates a new login session; any previous session of this student becomes invalid. */
export async function startStudentSession(studentDbId: string) {
  const sid = randomToken(16);
  const prev = await db.student.findUnique({ where: { id: studentDbId }, select: { activeSession: true } });
  await db.student.update({ where: { id: studentDbId }, data: { activeSession: sid } });
  if (prev?.activeSession) {
    // A newer login replaces an old one; if an exam is running, put it on the record.
    const open = await db.attempt.findMany({ where: { studentId: studentDbId, status: "in_progress" }, select: { id: true } });
    for (const a of open) await db.event.create({ data: { attemptId: a.id, type: "new_login", detail: "another login replaced this session", strike: false } });
  }
  (await cookies()).set(STUDENT_COOKIE, sign({ s: studentDbId, sid, exp: Date.now() + 12 * 3600_000 }), {
    httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", path: "/",
  });
}

/** Who the cookie says is logged in. NO database access: callers put the session check inside their own query. */
export async function studentSession(): Promise<{ s: string; sid: string } | null> {
  const t = (await cookies()).get(STUDENT_COOKIE)?.value;
  const data = verify<{ s: string; sid: string }>(t);
  return data?.s && data?.sid ? { s: data.s, sid: data.sid } : null;
}

export async function getStudent() {
  const t = (await cookies()).get(STUDENT_COOKIE)?.value;
  const data = verify<{ s: string; sid: string }>(t);
  if (!data) return null;
  const st = await db.student.findUnique({ where: { id: data.s } });
  if (!st || st.activeSession !== data.sid) return null; // kicked out by a newer login
  return st;
}
