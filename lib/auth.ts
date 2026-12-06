import { cookies } from "next/headers";
import { db } from "./db";
import { sign, verify, safeEqual, randomToken } from "./crypto";

const ADMIN_COOKIE = "qt_admin";
const STUDENT_COOKIE = "qt_student";

export function checkAdminPassword(pw: string): boolean {
  const expected = process.env.ADMIN_PASSWORD;
  return !!expected && safeEqual(pw, expected);
}

export async function setAdminCookie() {
  (await cookies()).set(ADMIN_COOKIE, sign({ admin: true, exp: Date.now() + 8 * 3600_000 }), {
    httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", path: "/",
  });
}

export async function isAdmin(): Promise<boolean> {
  const t = (await cookies()).get(ADMIN_COOKIE)?.value;
  return !!verify<{ admin: boolean }>(t)?.admin;
}

export async function clearCookies() {
  const c = await cookies();
  c.delete(ADMIN_COOKIE);
  c.delete(STUDENT_COOKIE);
}

/** Creates a new login session; any previous session of this student becomes invalid. */
export async function startStudentSession(studentDbId: string) {
  const sid = randomToken(16);
  await db.student.update({ where: { id: studentDbId }, data: { activeSession: sid } });
  (await cookies()).set(STUDENT_COOKIE, sign({ s: studentDbId, sid, exp: Date.now() + 12 * 3600_000 }), {
    httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", path: "/",
  });
}

export async function getStudent() {
  const t = (await cookies()).get(STUDENT_COOKIE)?.value;
  const data = verify<{ s: string; sid: string }>(t);
  if (!data) return null;
  const st = await db.student.findUnique({ where: { id: data.s } });
  if (!st || st.activeSession !== data.sid) return null; // kicked out by a newer login
  return st;
}
