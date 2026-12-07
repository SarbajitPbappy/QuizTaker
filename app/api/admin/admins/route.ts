import { z } from "zod";
import { guard, ok, fail, handle } from "@/lib/api";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { sendAdminInviteMail } from "@/lib/mail";
import { issueToken, unusablePasswordHash } from "@/lib/adminTokens";

export async function GET() {
  const g = await guard("super");
  if (g.err) return g.err;
  const admins = await db.admin.findMany({
    orderBy: { createdAt: "asc" },
    select: { id: true, email: true, name: true, role: true, active: true, lastLoginAt: true, acceptedAt: true, _count: { select: { exams: true } } },
  });
  return ok({ admins });
}

/**
 * Invite a teacher (or another super admin). The account starts with a password nobody knows; a one-time code is
 * EMAILED to them and they choose their own password. The super admin never sees or sets it.
 */
export async function POST(req: Request) {
  const g = await guard("super");
  if (g.err) return g.err;
  try {
    const b = z.object({ email: z.string().trim().email().max(200), name: z.string().trim().min(1).max(120), role: z.enum(["teacher", "super"]).default("teacher") }).parse(await req.json());
    const email = b.email.toLowerCase();
    if (await db.admin.findUnique({ where: { email } })) return fail("An admin with this email already exists");
    const a = await db.admin.create({ data: { email, name: b.name, role: b.role, passwordHash: unusablePasswordHash(), invitedById: g.admin.id } });
    const { code, ttlHours } = await issueToken(a.id, "invite");
    // The address the super admin is using right now: always correct, unlike a configured setting that may be stale.
    const appUrl = new URL(req.url).origin;
    const link = `${appUrl}/admin?email=${encodeURIComponent(email)}&code=${encodeURIComponent(code)}`;
    const mail = await sendAdminInviteMail(email, b.name, g.admin.name, code, link, ttlHours);
    await audit(g.admin, "admin_invited", email, `role=${b.role}${mail.ok ? "" : " (email failed)"}`);
    return ok({ id: a.id, emailed: mail.ok, emailError: mail.ok ? undefined : mail.error, devMode: mail.dev === true });
  } catch (e) { return handle(e); }
}
