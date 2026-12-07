import { db } from "./db";

type Actor = { id: string; email: string } | null;

/** Append-only record of who did what (visible to super admins). Never throws. */
export async function audit(admin: Actor, action: string, target?: string, detail?: string) {
  try {
    await db.adminLog.create({
      data: { adminId: admin?.id || null, adminEmail: admin?.email ?? "system", action, target: target ?? null, detail: detail?.slice(0, 500) ?? null },
    });
  } catch (e) {
    console.error("audit failed", e);
  }
}
