import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { guard, fail } from "@/lib/api";
import { examFor } from "@/lib/access";
import { db } from "@/lib/db";
import { sweepExpired } from "@/lib/attempts";
import { deadlineOf } from "@/lib/schedule";

const clean = (s: string) => s.replace(/[^\x20-\x7E]/g, "?"); // standard PDF fonts: Latin only

/** PDF of every student who attempted the exam: ID, name, email, marks. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard();
  if (g.err) return g.err;
  const { id } = await params;
  const exam = await examFor(g.admin, id);
  if (!exam) return fail("Exam not found", 404);
  await sweepExpired(id);
  const attempts = await db.attempt.findMany({
    where: { examId: id, startedAt: { not: null } }, include: { student: true }, orderBy: { student: { studentId: "asc" } },
  });
  const totalStudents = await db.examStudent.count({ where: { examId: id } });

  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 595, H = 842, M = 40;
  const cols = [M, M + 28, M + 120, M + 270, M + 450]; // #, id, name, email, marks
  let page = doc.addPage([W, H]);
  let y = H - M;
  const text = (t: string, x: number, yy: number, f = font, size = 9) => page.drawText(clean(t), { x, y: yy, size, font: f, color: rgb(0.1, 0.1, 0.15) });
  text(exam.title, M, y, bold, 15); y -= 18;
  text(`Results report - generated ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC`, M, y); y -= 12;
  text(`Attempted: ${attempts.length} of ${totalStudents} students | Total marks: ${exam.totalMarks} | Duration: ${exam.durationMin} min`, M, y); y -= 22;
  const header = () => {
    ["#", "Student ID", "Name", "Email", "Marks"].forEach((h, i) => text(h, cols[i], y, bold));
    page.drawLine({ start: { x: M, y: y - 4 }, end: { x: W - M, y: y - 4 }, thickness: 0.8, color: rgb(0.3, 0.3, 0.4) });
    y -= 18;
  };
  header();
  attempts.forEach((a, i) => {
    if (y < M + 20) { page = doc.addPage([W, H]); y = H - M; header(); }
    const onTime = a.submittedAt && a.startedAt ? a.submittedAt.getTime() <= deadlineOf(a.startedAt, exam.durationMin, exam.closesAt) + 20_000 : false;
    const marks = a.score == null ? "not graded" : `${a.score} / ${exam.totalMarks}`;
    const flag = a.status === "disqualified" ? " (DQ)" : !onTime && a.status !== "in_progress" ? " (auto-closed)" : "";
    text(String(i + 1), cols[0], y); text(a.student.studentId, cols[1], y);
    text(a.student.name.slice(0, 30), cols[2], y); text((a.student.email ?? "-").slice(0, 34), cols[3], y);
    text(marks + flag, cols[4], y);
    y -= 15;
  });
  const bytes = await doc.save();
  return new Response(Buffer.from(bytes), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="results-${exam.id}.pdf"` },
  });
}
