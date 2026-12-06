import * as XLSX from "xlsx";
import { db } from "./db";
import { onEmailChanged } from "./invites";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function pick(row: Record<string, any>, names: string[]): string {
  for (const k of Object.keys(row)) {
    const norm = k.toLowerCase().replace(/[^a-z]/g, "");
    if (names.includes(norm)) return String(row[k] ?? "").trim();
  }
  return "";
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
    const email = pick(r, ["email", "emailaddress", "mail"]).toLowerCase();
    if (!studentId || !name) return errors.push(`Row ${i + 2}: id and name are required`);
    if (seen.has(studentId)) return errors.push(`Row ${i + 2}: duplicate id ${studentId}`);
    if (email && !EMAIL_RE.test(email)) return errors.push(`Row ${i + 2}: invalid email "${email}"`);
    seen.add(studentId);
    rows.push({ studentId, name, email: email || null });
  });
  return { rows, errors };
}

export async function importRoster(rows: RosterRow[]) {
  let created = 0, updated = 0, emailChanged = 0;
  for (const r of rows) {
    const ex = await db.student.findUnique({ where: { studentId: r.studentId } });
    if (!ex) {
      const s = await db.student.create({ data: r });
      created++;
      if (r.email) { emailChanged++; await onEmailChanged(s.id); }
    } else {
      // An empty email cell in a re-upload does not erase an existing email.
      const newEmail = r.email ?? ex.email;
      await db.student.update({ where: { id: ex.id }, data: { name: r.name, email: newEmail } });
      updated++;
      if (newEmail && newEmail !== ex.email) { emailChanged++; await onEmailChanged(ex.id); }
    }
  }
  return { created, updated, emailChanged };
}

export { EMAIL_RE };
