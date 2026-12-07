import { z } from "zod";
import { guard, ok, fail, handle } from "@/lib/api";
import { db } from "@/lib/db";
import { examFor, cleanSection } from "@/lib/access";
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
 * Enroll students in this exam. They always come from the EXAM OWNER's own student list (so a super admin managing a
 * teacher's exam cannot pull in students from anywhere else). Four ways:
 *  - JSON {mode:"section", section}: everyone in one of the owner's sections ("__none__" = students without a section)
 *  - JSON {mode:"all"}: every student on the owner's list
 *  - JSON {mode:"ids", text}: pasted student IDs from the owner's list (others are reported and ignored)
 *  - multipart `file` + `section` (teachers only): a class list, uploaded into that section and enrolled
 */
export async function POST(req: Request, { params }: Ctx) {
  const g = await guard();
  if (g.err) return g.err;
  try {
    const { id } = await params;
    const exam = await examFor(g.admin, id);
    if (!exam) return fail("Exam not found", 404);
    const ownerId = exam.ownerId ?? g.admin.id;
    const ownerList = { rosterEntries: { some: { adminId: ownerId } } };
    let ids: string[] = [];
    let info: Record<string, unknown> = {};
    if ((req.headers.get("content-type") ?? "").includes("multipart/form-data")) {
      if (g.admin.role === "super") return fail("Class lists are uploaded by teachers. Ask the exam's teacher, or use Students → Sections → Move.", 403);
      const fd = await req.formData();
      const f = fd.get("file");
      if (!(f instanceof File)) return fail("Attach a PDF, CSV or XLSX file");
      const section = cleanSection(fd.get("section")) ?? exam.section;
      if (!section) return fail("Enter the section these students belong to (for example 67 B)");
      const buf = Buffer.from(await f.arrayBuffer());
      const { rows, errors } = f.name.toLowerCase().endsWith(".pdf") ? await parseRosterPdf(buf) : parseRoster(buf);
      if (!rows.length) return fail("No valid rows. " + errors.join("; "));
      const r = await importRoster(rows, g.admin, section); // creates/links the students on THIS teacher's list
      ids = r.ids;
      info = { created: r.created, updated: r.updated, section, errors: [...errors, ...r.errors] };
    } else {
      const b = z.object({ mode: z.enum(["all", "ids", "section"]), text: z.string().max(200_000).optional(), section: z.string().max(80).optional() }).parse(await req.json());
      if (b.mode === "all") {
        ids = (await db.student.findMany({ where: ownerList, select: { id: true } })).map((s) => s.id);
      } else if (b.mode === "section") {
        const sec = b.section === "__none__" ? null : cleanSection(b.section);
        if (b.section === undefined || (sec === null && b.section !== "__none__")) return fail("Choose a section");
        ids = (await db.rosterEntry.findMany({ where: { adminId: ownerId, section: sec }, select: { studentId: true } })).map((r) => r.studentId);
        info = { section: sec ?? "(no section)" };
        if (!ids.length) return fail("That section has no students");
      } else {
        const wanted = [...new Set((b.text ?? "").split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean))];
        const found = await db.student.findMany({ where: { studentId: { in: wanted }, ...ownerList }, select: { id: true, studentId: true } });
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
