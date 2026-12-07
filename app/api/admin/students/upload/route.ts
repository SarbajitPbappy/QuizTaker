import { guard, ok, fail, handle } from "@/lib/api";
import { parseRoster, parseRosterPdf, importRoster } from "@/lib/roster";
import { audit } from "@/lib/audit";
import { cleanSection } from "@/lib/access";

/** Upload a class list into a named section on the TEACHER's own list (existing students are linked, not duplicated). */
export async function POST(req: Request) {
  const g = await guard();
  if (g.err) return g.err;
  try {
    const fd = await req.formData();
    const f = fd.get("file");
    if (!(f instanceof File)) return fail("Attach a PDF, CSV or XLSX file");
    const section = cleanSection(fd.get("section")); // optional for now; the sections screens make it required
    const buf = Buffer.from(await f.arrayBuffer());
    const { rows, errors } = f.name.toLowerCase().endsWith(".pdf") ? await parseRosterPdf(buf) : parseRoster(buf);
    if (!rows.length) return fail("No valid rows. " + errors.join("; "));
    const { ids: _ids, errors: linkErrors, ...result } = await importRoster(rows, g.admin, section);
    await audit(g.admin, "students_uploaded", `${f.name}${section ? " -> " + section : ""}`, JSON.stringify(result));
    return ok({ ...result, section, errors: [...errors, ...linkErrors] });
  } catch (e) { return handle(e); }
}
