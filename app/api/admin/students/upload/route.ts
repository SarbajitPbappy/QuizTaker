import { guard, ok, fail, handle } from "@/lib/api";
import { parseRoster, parseRosterPdf, importRoster } from "@/lib/roster";
import { audit } from "@/lib/audit";

export async function POST(req: Request) {
  const g = await guard();
  if (g.err) return g.err;
  try {
    const f = (await req.formData()).get("file");
    if (!(f instanceof File)) return fail("Attach a PDF, CSV or XLSX file");
    const buf = Buffer.from(await f.arrayBuffer());
    const { rows, errors } = f.name.toLowerCase().endsWith(".pdf") ? await parseRosterPdf(buf) : parseRoster(buf);
    if (!rows.length) return fail("No valid rows. " + errors.join("; "));
    const { ids: _ids, ...result } = await importRoster(rows);
    await audit(g.admin, "students_uploaded", f.name, JSON.stringify(result));
    return ok({ ...result, errors });
  } catch (e) { return handle(e); }
}
