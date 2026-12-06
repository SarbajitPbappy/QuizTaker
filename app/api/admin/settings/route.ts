import { z } from "zod";
import { requireAdmin, ok, handle } from "@/lib/api";
import { getSettings, setSetting } from "@/lib/settings";
import { db } from "@/lib/db";

export async function GET() {
  const d = await requireAdmin(); if (d) return d;
  const logs = await db.mailLog.findMany({ orderBy: { createdAt: "desc" }, take: 20 });
  return ok({ settings: await getSettings(), smtpConfigured: !!process.env.SMTP_HOST, logs });
}

export async function PUT(req: Request) {
  const d = await requireAdmin(); if (d) return d;
  try {
    const b = z.object({
      emailEnabled: z.boolean().optional(),
      mailFrom: z.string().email().optional(),
      appUrl: z.string().url().optional(),
    }).parse(await req.json());
    if (b.emailEnabled !== undefined) await setSetting("emailEnabled", String(b.emailEnabled));
    if (b.mailFrom) await setSetting("mailFrom", b.mailFrom);
    if (b.appUrl) await setSetting("appUrl", b.appUrl);
    return ok({ settings: await getSettings() });
  } catch (e) { return handle(e); }
}
