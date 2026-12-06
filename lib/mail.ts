import nodemailer from "nodemailer";
import { db } from "./db";
import { getSettings } from "./settings";

export type MailResult = { ok: boolean; error?: string; dev?: boolean };

function transport() {
  const host = process.env.SMTP_HOST;
  if (!host) return null;
  return nodemailer.createTransport({
    host,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === "true",
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
  });
}

/** All mail goes out from the single configured sender address. */
export async function sendMail(to: string, subject: string, text: string, kind: string): Promise<MailResult> {
  const { mailFrom } = await getSettings();
  const t = transport();
  let res: MailResult;
  if (!t) {
    // Dev mode: no SMTP configured, just log it.
    console.log(`\n[mail:dev] from=${mailFrom} to=${to}\nsubject: ${subject}\n${text}\n`);
    res = { ok: true, dev: true };
  } else {
    try {
      await t.sendMail({ from: mailFrom, to, subject, text });
      res = { ok: true };
    } catch (e: any) {
      res = { ok: false, error: String(e?.message ?? e).slice(0, 300) };
    }
  }
  await db.mailLog.create({
    data: { toEmail: to, subject, kind, ok: res.ok, error: res.error ?? (res.dev ? "dev-mode (not actually sent)" : null) },
  });
  return res;
}

export async function sendOtpMail(to: string, name: string, code: string) {
  return sendMail(
    to,
    "Your quiz login code",
    `Hello ${name},\n\nYour one-time login code is: ${code}\n\nIt expires in 10 minutes. If you did not request it, ignore this email.\n`,
    "otp",
  );
}

export async function sendInviteMail(to: string, name: string, examTitle: string, link: string) {
  return sendMail(
    to,
    `Exam link: ${examTitle}`,
    `Hello ${name},\n\nYour exam "${examTitle}" is available here:\n${link}\n\nOpen the link and log in with your student ID. The link does not log you in by itself and cannot be used by anyone else.\n`,
    "invite",
  );
}
