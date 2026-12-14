import { z } from "zod";
import { guard, ok, fail, handle } from "@/lib/api";
import { db } from "@/lib/db";
import { extractText, MAX_SOURCE_CHARS } from "@/lib/extract";
import { randomToken } from "@/lib/crypto";
import { audit } from "@/lib/audit";
import { cleanSection } from "@/lib/access";
import { scheduleProblem } from "@/lib/schedule";

/** Teachers see only their own exams; super admins see all (with the owner's name). */
export async function GET(req: Request) {
  const g = await guard();
  if (g.err) return g.err;
  const u = new URL(req.url);
  const sec = u.searchParams.get("section"), owner = u.searchParams.get("adminId");
  const filter = { ...(sec === null ? {} : { section: sec === "__none__" ? null : sec }), ...(owner && g.admin.role === "super" ? { ownerId: owner } : {}) };
  const exams = await db.exam.findMany({
    where: g.admin.role === "super" ? filter : { ownerId: g.admin.id, ...filter },
    orderBy: { createdAt: "desc" },
    select: {
      id: true, title: true, section: true, ownerId: true, status: true, durationMin: true, opensAt: true, closesAt: true, totalMarks: true, accessToken: true, maxStrikes: true, autoDisqualify: true, requireCamera: true,
      owner: { select: { name: true, email: true } }, _count: { select: { attempts: true, enrollments: true } },
    },
  });
  return ok({ exams });
}

export async function POST(req: Request) {
  const g = await guard();
  if (g.err) return g.err;
  if (g.admin.role === "super") return fail("Super admins supervise; teachers create and run exams. Invite a teacher account (Teachers tab) or transfer an existing exam to one.", 403);
  try {
    const fd = await req.formData();
    const b = z.object({
      title: z.string().min(1).max(200),
      section: z.string().max(80),
      pattern: z.string().min(10, "Describe the question pattern and marks distribution"),
      criteria: z.string().min(5, "Describe evaluation criteria"),
      durationMin: z.coerce.number().int().min(1).max(600),
      opensAt: z.union([z.literal(""), z.iso.datetime({ offset: true })]).optional().transform((v) => (v ? new Date(v) : null)),
      closesAt: z.union([z.literal(""), z.iso.datetime({ offset: true })]).optional().transform((v) => (v ? new Date(v) : null)),
      totalMarks: z.coerce.number().int().min(1).max(1000),
      maxStrikes: z.coerce.number().int().min(1).max(50).default(3),
      autoDisqualify: z.enum(["true", "false"]).default("false").transform((v) => v === "true"),
      requireCamera: z.enum(["true", "false"]).default("false").transform((v) => v === "true"),
      allowGallery: z.enum(["true", "false"]).default("false").transform((v) => v === "true"),
    }).parse(Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === "string")));
    const section = cleanSection(b.section);
    if (!section) return fail("Choose the section this exam is for");
    const problem = scheduleProblem(b.opensAt, b.closesAt, true);
    if (problem) return fail(problem);
    // Must be one of the teacher's own sections (so enrolling works and labels never drift because of typos).
    if (!(await db.rosterEntry.findFirst({ where: { adminId: g.admin.id, section }, select: { studentId: true } })))
      return fail(`You have no students in section "${section}". Upload or add that class in the Students tab first, or choose one of your existing sections.`);
    let text = String(fd.get("pastedText") ?? "");
    for (const f of fd.getAll("files")) {
      if (f instanceof File && f.size) text += `\n\n=== ${f.name} ===\n` + (await extractText(f.name, Buffer.from(await f.arrayBuffer())));
    }
    text = text.trim();
    if (text.length < 200) return fail("Provide source material (slides/PDF/text) — extracted text is too short.");
    const truncated = text.length > MAX_SOURCE_CHARS;
    const exam = await db.exam.create({ data: { ...b, section, sourceText: text.slice(0, MAX_SOURCE_CHARS), accessToken: randomToken(18), ownerId: g.admin.id } });
    await audit(g.admin, "exam_created", exam.title);
    return ok({ id: exam.id, chars: Math.min(text.length, MAX_SOURCE_CHARS), truncated });
  } catch (e) { return handle(e); }
}
