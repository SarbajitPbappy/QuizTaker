import { requireAdmin, ok, fail, handle } from "@/lib/api";
import { parseRoster, parseRosterPdf, importRoster } from "@/lib/roster";

export async function POST(req: Request) {
  const d = await requireAdmin(); if (d) return d;
  try {
    const f = (await req.formData()).get("file");
    if (!(f instanceof File)) return fail("Attach a PDF, CSV or XLSX file");
    const buf = Buffer.from(await f.arrayBuffer());
    const { rows, errors } = f.name.toLowerCase().endsWith(".pdf") ? await parseRosterPdf(buf) : parseRoster(buf);
    if (!rows.length) return fail("No valid rows. " + errors.join("; "));
    const result = await importRoster(rows);
    return ok({ ...result, errors });
  } catch (e) { return handle(e); }
}
