import { guard, ok, fail, handle } from "@/lib/api";
import { parseRoster, parseRosterPdf, importRoster } from "@/lib/roster";
import { audit } from "@/lib/audit";
import { cleanSection } from "@/lib/access";

/** Upload a class list into a named section on the TEACHER's own list (existing students are linked, not duplicated). */
export async function POST(req: Request) {
  const g = await guard();
  if (g.err) return g.err;
  if (g.admin.role === "super") return fail("Class lists are uploaded by teachers. Super admins supervise; use Students → Sections → Move to reassign existing students.", 403);
  try {
    const fd = await req.formData();
    const f = fd.get("file");
    if (!(f instanceof File)) return fail("Attach a PDF, CSV or XLSX file");
    const section = cleanSection(fd.get("section"));
    if (!section) return fail("Enter the section these students belong to (for example 67 B)");
    const buf = Buffer.from(await f.arrayBuffer());
    const { rows, errors } = f.name.toLowerCase().endsWith(".pdf") ? await parseRosterPdf(buf) : parseRoster(buf);
    if (!rows.length) return fail("No valid rows. " + errors.join("; "));
    const { ids: _ids, errors: linkErrors, ...result } = await importRoster(rows, g.admin, section);
    await audit(g.admin, "students_uploaded", `${f.name}${section ? " -> " + section : ""}`, JSON.stringify(result));
    return ok({ ...result, section, errors: [...errors, ...linkErrors] });
  } catch (e) { return handle(e); }
}
