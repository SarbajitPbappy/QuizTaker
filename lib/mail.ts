import nodemailer from "nodemailer";
import { db } from "./db";
import { getSettings } from "./settings";
import { decryptSecret } from "./secrets";

export type MailResult = { ok: boolean; error?: string; dev?: boolean; from?: string; viaTeacher?: boolean };
type SendOpts = { teacherId?: string | null };

const smtpBase = () => ({
  host: process.env.SMTP_HOST as string,
  port: Number(process.env.SMTP_PORT || 587),
  secure: process.env.SMTP_SECURE === "true",
});

/** Transport for the central mailbox (the SMTP_USER account). */
function centralTransport() {
  if (!process.env.SMTP_HOST) return null;
  return nodemailer.createTransport({ ...smtpBase(), auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined });
}

/** Transport that logs in as a teacher, using that teacher's own mailbox password. */
export function teacherTransport(email: string, password: string) {
  return nodemailer.createTransport({ ...smtpBase(), auth: { user: email, pass: password } });
}

/** A teacher whose own mailbox can be used (SMTP is configured, they saved a password and it can still be decrypted). */
async function loadTeacher(teacherId?: string | null) {
  if (!teacherId) return null;
  const t = await db.admin.findUnique({ where: { id: teacherId }, select: { id: true, name: true, email: true, role: true, active: true, mailPasswordEnc: true } });
  if (!t || t.role !== "teacher" || !t.active) return null;
  const password = t.mailPasswordEnc ? decryptSecret(t.mailPasswordEnc) : null;
  return { id: t.id, name: t.name, email: t.email, password };
}

/**
 * Sends one email. Student-facing mail passes the responsible teacher:
 *  1. teacher saved their own mailbox password  -> sent AS that teacher (From = the teacher's own address);
 *  2. otherwise, or if their mailbox rejects it -> sent from the central mailbox, with the teacher's name and Reply-To.
 * System mail (admin invitations, password resets) passes no teacher and always uses the central mailbox.
 */
export async function sendMail(to: string, subject: string, text: string, kind: string, opts: SendOpts = {}): Promise<MailResult> {
  const { mailFrom } = await getSettings();
  const teacher = await loadTeacher(opts.teacherId);
  const central = centralTransport();
  const centralFrom = teacher ? { name: `${teacher.name} (QuizTaker)`, address: mailFrom } : mailFrom;
  const replyTo = teacher?.email;
  let res: MailResult;
  let note = "";

  if (!central) {
    // Dev mode: no SMTP configured, just log it (the log shows which mailbox would be used).
    const via = teacher?.password ? `teacher:${teacher.email}` : `central:${mailFrom}${teacher ? ` reply-to:${teacher.email}` : ""}`;
    console.log(`\n[mail:dev] from=${teacher?.password ? teacher.email : mailFrom} via=${via} to=${to}\nsubject: ${subject}\n${text}\n`);
    res = { ok: true, dev: true, from: teacher?.password ? teacher.email : mailFrom, viaTeacher: !!teacher?.password };
  } else {
    res = { ok: false };
    if (teacher?.password) {
      try {
        await teacherTransport(teacher.email, teacher.password).sendMail({ from: { name: teacher.name, address: teacher.email }, to, subject, text });
        res = { ok: true, from: teacher.email, viaTeacher: true };
      } catch (e: any) {
        note = `teacher mailbox failed (${String(e?.message ?? e).slice(0, 120)}); sent from the central mailbox instead`;
      }
    }
    if (!res.ok) {
      try {
        await central.sendMail({ from: centralFrom, to, subject, text, ...(replyTo ? { replyTo } : {}) });
        res = { ok: true, from: mailFrom, viaTeacher: false };
      } catch (e: any) {
        res = { ok: false, error: String(e?.message ?? e).slice(0, 300), from: mailFrom };
      }
    }
  }
  await db.mailLog.create({
    data: { toEmail: to, subject, kind, ok: res.ok, fromEmail: res.from ?? null, error: res.error ?? (note || (res.dev ? "dev-mode (not actually sent)" : null)) },
  });
  return res;
}

export async function sendOtpMail(to: string, name: string, code: string, opts: SendOpts = {}) {
  return sendMail(
    to,
    "Your quiz login PIN",
    `Hello ${name},\n\nYour temporary login PIN is: ${code}\n\nIt expires in 10 minutes. If you did not request it, ignore this email.\n`,
    "otp",
    opts,
  );
}

export async function sendInviteMail(to: string, name: string, examTitle: string, link: string, opts: SendOpts = {}, when = "") {
  return sendMail(
    to,
    `Exam link: ${examTitle}`,
    `Hello ${name},\n\nYour exam "${examTitle}" is available here:\n${link}\n${when}\nOpen the link and log in with your student ID. The link does not log you in by itself and cannot be used by anyone else.\n`,
    "invite",
    opts,
  );
}

export async function sendAdminInviteMail(to: string, name: string, invitedBy: string, code: string, link: string, ttlHours: number) {
  return sendMail(
    to,
    "You are invited to QuizTaker",
    `Hello ${name},\n\n${invitedBy} invited you to QuizTaker as a teacher.\n\nYour one-time invitation code: ${code}\n\nOpen this link, then choose your own password:\n${link}\n\nOr go to the site's admin page, choose "I have an invitation code", and enter your email and the code above.\n\nThe code works once and expires in ${ttlHours} hours. If you were not expecting this, ignore this email.\n`,
    "admin_invite",
  );
}

export async function sendAdminResetMail(to: string, name: string, code: string, link: string, ttlHours: number) {
  return sendMail(
    to,
    "QuizTaker password reset",
    `Hello ${name},\n\nA password reset was requested for your QuizTaker admin account.\n\nYour one-time code: ${code}\n\nOpen this link to choose a new password:\n${link}\n\nThe code works once and expires in ${ttlHours} hours. If you did not ask for this, you can ignore this email; your current password stays unchanged until the code is used.\n`,
    "admin_reset",
  );
}
