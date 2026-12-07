import * as XLSX from "xlsx";
import { db } from "./db";
import { onEmailChanged } from "./invites";
import { isAllowedEmail, normEmail, EMAIL_RULE } from "./email";


function pick(row: Record<string, any>, names: string[]): string {
  for (const k of Object.keys(row)) {
    const norm = k.toLowerCase().replace(/[^a-z]/g, "");
    if (names.includes(norm)) return String(row[k] ?? "").trim();
  }
  return "";
}

/** Student list printed from the DIU teacher portal: lines like "263-10-051Udita Banik". */
export async function parseRosterPdf(buf: Buffer): Promise<{ rows: RosterRow[]; errors: string[] }> {
  const pdf = (await import("pdf-parse/lib/pdf-parse.js" as any)).default;
  const text: string = (await pdf(buf)).text;
  const rows: RosterRow[] = [];
  const seen = new Set<string>();
  for (const line of text.split("\n")) {
    const m = line.trim().match(/^(\d{3}-\d{2}-\d{3,4})\s*([A-Za-z][^\d]*?)\s*$/);
    if (!m || seen.has(m[1])) continue;
    seen.add(m[1]);
    rows.push({ studentId: m[1], name: m[2].replace(/\s+/g, " "), email: null });
  }
  return { rows, errors: rows.length ? [] : ["No 'ID Name' lines found in the PDF"] };
}

export type RosterRow = { studentId: string; name: string; email: string | null };

export function parseRoster(buf: Buffer): { rows: RosterRow[]; errors: string[] } {
  const wb = XLSX.read(buf, { type: "buffer" });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const json = XLSX.utils.sheet_to_json<Record<string, any>>(sheet, { defval: "" });
  const rows: RosterRow[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();
  json.forEach((r, i) => {
    const studentId = pick(r, ["id", "studentid", "studentno", "roll", "rollno"]);
    const name = pick(r, ["name", "studentname", "fullname"]);
    const email = normEmail(pick(r, ["email", "emailaddress", "mail"]));
    if (!studentId || !name) return errors.push(`Row ${i + 2}: id and name are required`);
    if (seen.has(studentId)) return errors.push(`Row ${i + 2}: duplicate id ${studentId}`);
    if (email && !isAllowedEmail(email)) return errors.push(`Row ${i + 2}: "${email}" rejected. ${EMAIL_RULE}`);
    seen.add(studentId);
    rows.push({ studentId, name, email: email || null });
  });
  return { rows, errors };
}

export async function importRoster(rows: RosterRow[]) {
  let created = 0, updated = 0, emailChanged = 0;
  const ids: string[] = []; // database ids of every student in the file (used to enroll them in an exam)
  for (const r of rows) {
    const ex = await db.student.findUnique({ where: { studentId: r.studentId } });
    if (!ex) {
      const s = await db.student.create({ data: r });
      ids.push(s.id);
      created++;
      if (r.email) { emailChanged++; await onEmailChanged(s.id); }
    } else {
      // An empty email cell in a re-upload does not erase an existing email.
      const newEmail = r.email ?? ex.email;
      await db.student.update({ where: { id: ex.id }, data: { name: r.name, email: newEmail } });
      ids.push(ex.id);
      updated++;
      if (newEmail && newEmail !== ex.email) { emailChanged++; await onEmailChanged(ex.id); }
    }
  }
  return { created, updated, emailChanged, ids };
}
