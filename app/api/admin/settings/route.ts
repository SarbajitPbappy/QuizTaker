import { z } from "zod";
import { guard, ok, handle } from "@/lib/api";
import { getSettings, setSetting } from "@/lib/settings";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { configWarnings } from "@/lib/env";

// Global settings (email on/off, sender, site URL) affect every teacher, so only super admins may use them.
export async function GET() {
  const g = await guard("super");
  if (g.err) return g.err;
  const logs = await db.mailLog.findMany({ orderBy: { createdAt: "desc" }, take: 20 });
  const size = await db.$queryRaw<{ b: bigint }[]>`select pg_database_size(current_database()) b`.catch(() => [{ b: BigInt(0) }]);
  return ok({ dbBytes: Number(size[0].b), settings: await getSettings(), smtpConfigured: !!process.env.SMTP_HOST, logs, warnings: configWarnings() });
}

export async function PUT(req: Request) {
  const g = await guard("super");
  if (g.err) return g.err;
  try {
    const b = z.object({
      emailEnabled: z.boolean().optional(),
      mailFrom: z.string().email().optional(),
      appUrl: z.string().url().optional(),
    }).parse(await req.json());
    if (b.emailEnabled !== undefined) await setSetting("emailEnabled", String(b.emailEnabled));
    if (b.mailFrom) await setSetting("mailFrom", b.mailFrom);
    if (b.appUrl) await setSetting("appUrl", b.appUrl);
    await audit(g.admin, "settings_changed", undefined, JSON.stringify(b));
    return ok({ settings: await getSettings() });
  } catch (e) { return handle(e); }
}
