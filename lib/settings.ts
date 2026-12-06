import { db } from "./db";

export const DEFAULT_MAIL_FROM = "bappy.cse0640.c@diu.edu.bd";

export type AppSettings = {
  emailEnabled: boolean; // master toggle: invites + OTP login
  mailFrom: string;
  appUrl: string;
};

export async function getSettings(): Promise<AppSettings> {
  const rows = await db.setting.findMany();
  const m = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return {
    emailEnabled: m.emailEnabled === undefined ? true : m.emailEnabled === "true",
    mailFrom: m.mailFrom || process.env.MAIL_FROM || DEFAULT_MAIL_FROM,
    appUrl: (m.appUrl || process.env.APP_URL || "http://localhost:3000").replace(/\/+$/, ""),
  };
}

export async function setSetting(key: string, value: string) {
  await db.setting.upsert({ where: { key }, update: { value }, create: { key, value } });
}
