import { z } from "zod";
import { guard, ok, fail, handle } from "@/lib/api";
import { db } from "@/lib/db";
import { extractText, MAX_SOURCE_CHARS } from "@/lib/extract";
import { randomToken } from "@/lib/crypto";
import { audit } from "@/lib/audit";

/** Teachers see only their own exams; super admins see all (with the owner's name). */
export async function GET() {
  const g = await guard();
  if (g.err) return g.err;
  const exams = await db.exam.findMany({
    where: g.admin.role === "super" ? {} : { ownerId: g.admin.id },
    orderBy: { createdAt: "desc" },
    select: {
      id: true, title: true, status: true, durationMin: true, totalMarks: true, accessToken: true, maxStrikes: true, autoDisqualify: true, requireCamera: true,
      owner: { select: { name: true, email: true } }, _count: { select: { attempts: true, enrollments: true } },
    },
  });
  return ok({ exams });
}

export async function POST(req: Request) {
  const g = await guard();
  if (g.err) return g.err;
  try {
    const fd = await req.formData();
    const b = z.object({
      title: z.string().min(1).max(200),
      pattern: z.string().min(10, "Describe the question pattern and marks distribution"),
      criteria: z.string().min(5, "Describe evaluation criteria"),
      durationMin: z.coerce.number().int().min(1).max(600),
      totalMarks: z.coerce.number().int().min(1).max(1000),
      maxStrikes: z.coerce.number().int().min(1).max(50).default(3),
      autoDisqualify: z.enum(["true", "false"]).default("false").transform((v) => v === "true"),
      requireCamera: z.enum(["true", "false"]).default("false").transform((v) => v === "true"),
    }).parse(Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === "string")));
    let text = String(fd.get("pastedText") ?? "");
    for (const f of fd.getAll("files")) {
      if (f instanceof File && f.size) text += `\n\n=== ${f.name} ===\n` + (await extractText(f.name, Buffer.from(await f.arrayBuffer())));
    }
    text = text.trim();
    if (text.length < 200) return fail("Provide source material (slides/PDF/text) — extracted text is too short.");
    const truncated = text.length > MAX_SOURCE_CHARS;
    const exam = await db.exam.create({ data: { ...b, sourceText: text.slice(0, MAX_SOURCE_CHARS), accessToken: randomToken(18), ownerId: g.admin.id } });
    await audit(g.admin, "exam_created", exam.title);
    return ok({ id: exam.id, chars: Math.min(text.length, MAX_SOURCE_CHARS), truncated });
  } catch (e) { return handle(e); }
}
