import { z } from "zod";
import { guard, ok, fail, handle } from "@/lib/api";
import { db } from "@/lib/db";
import { examFor, studentScope } from "@/lib/access";
import { parseRoster, parseRosterPdf, importRoster } from "@/lib/roster";
import { sendPendingInvites } from "@/lib/invites";
import { audit } from "@/lib/audit";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_: Request, { params }: Ctx) {
  const g = await guard();
  if (g.err) return g.err;
  const { id } = await params;
  if (!(await examFor(g.admin, id))) return fail("Exam not found", 404);
  const rows = await db.examStudent.findMany({ where: { examId: id }, include: { student: { select: { studentId: true, name: true, email: true } } }, orderBy: { student: { studentId: "asc" } }, take: 2000 });
  return ok({ students: rows.map((r) => r.student) });
}

/**
 * Enroll students in this exam. Three ways:
 *  - multipart `file` (PDF / CSV / XLSX class list): students are created/updated AND enrolled
 *  - JSON {mode:"all"}: every student on your own list
 *  - JSON {mode:"ids", text}: pasted student IDs from your own list (unknown or not-yours IDs are reported and ignored)
 */
export async function POST(req: Request, { params }: Ctx) {
  const g = await guard();
  if (g.err) return g.err;
  try {
    const { id } = await params;
    const exam = await examFor(g.admin, id);
    if (!exam) return fail("Exam not found", 404);
    let ids: string[] = [];
    let info: Record<string, unknown> = {};
    if ((req.headers.get("content-type") ?? "").includes("multipart/form-data")) {
      const f = (await req.formData()).get("file");
      if (!(f instanceof File)) return fail("Attach a PDF, CSV or XLSX file");
      const buf = Buffer.from(await f.arrayBuffer());
      const { rows, errors } = f.name.toLowerCase().endsWith(".pdf") ? await parseRosterPdf(buf) : parseRoster(buf);
      if (!rows.length) return fail("No valid rows. " + errors.join("; "));
      const r = await importRoster(rows, g.admin); // creates/links the students on THIS admin's list
      ids = r.ids;
      info = { created: r.created, updated: r.updated, errors: [...errors, ...r.errors] };
    } else {
      const b = z.object({ mode: z.enum(["all", "ids"]), text: z.string().max(200_000).optional() }).parse(await req.json());
      if (b.mode === "all") {
        ids = (await db.student.findMany({ where: studentScope(g.admin), select: { id: true } })).map((s) => s.id); // your own students only
      } else {
        const wanted = [...new Set((b.text ?? "").split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean))];
        const found = await db.student.findMany({ where: { studentId: { in: wanted }, ...studentScope(g.admin) }, select: { id: true, studentId: true } });
        ids = found.map((s) => s.id);
        info = { unknown: wanted.filter((w) => !found.some((f) => f.studentId === w)) };
      }
    }
    const res = await db.examStudent.createMany({ data: ids.map((studentId) => ({ examId: id, studentId })), skipDuplicates: true });
    const invites = exam.status === "published" ? await sendPendingInvites(id) : undefined; // new students with an email get the link now
    await audit(g.admin, "students_enrolled", exam.title, `${res.count} new`);
    return ok({ enrolledNow: res.count, ...info, invites });
  } catch (e) { return handle(e); }
}

export async function DELETE(req: Request, { params }: Ctx) {
  const g = await guard();
  if (g.err) return g.err;
  try {
    const { id } = await params;
    if (!(await examFor(g.admin, id))) return fail("Exam not found", 404);
    const { studentId } = z.object({ studentId: z.string() }).parse(await req.json());
    const st = await db.student.findUnique({ where: { studentId } });
    if (st) await db.examStudent.deleteMany({ where: { examId: id, studentId: st.id } });
    return ok();
  } catch (e) { return handle(e); }
}
