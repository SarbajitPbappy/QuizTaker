import JSZip from "jszip";

export const MAX_SOURCE_CHARS = 600_000;

function xmlText(xml: string, tag: string): string {
  const re = new RegExp(`<${tag}[^>]*>([^<]*)</${tag}>`, "g");
  const out: string[] = [];
  let m;
  while ((m = re.exec(xml))) out.push(m[1]);
  return out.join(" ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'");
}

export async function extractText(name: string, buf: Buffer): Promise<string> {
  const lower = name.toLowerCase();
  if (lower.endsWith(".pdf")) {
    const pdf = (await import("pdf-parse/lib/pdf-parse.js" as any)).default;
    try { return (await pdf(buf)).text; }
    catch (e: any) { throw new Error(`Could not read ${name} (${e?.message ?? "bad PDF"}). Re-export it as a normal PDF or paste its text instead.`); }
  }
  if (lower.endsWith(".pptx")) {
    const zip = await JSZip.loadAsync(buf);
    const slides = Object.keys(zip.files)
      .filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f))
      .sort((a, b) => parseInt(a.match(/\d+/)![0]) - parseInt(b.match(/\d+/)![0]));
    const parts: string[] = [];
    for (const [i, f] of slides.entries()) parts.push(`[Slide ${i + 1}] ` + xmlText(await zip.files[f].async("string"), "a:t"));
    return parts.join("\n");
  }
  if (lower.endsWith(".docx")) {
    const zip = await JSZip.loadAsync(buf);
    const xml = await zip.files["word/document.xml"]?.async("string");
    return xml ? xml.split("</w:p>").map((p) => xmlText(p, "w:t")).join("\n") : "";
  }
  if (/\.(txt|md|csv)$/.test(lower)) return buf.toString("utf8");
  throw new Error(`Unsupported file type: ${name} (use PDF, PPTX, DOCX, TXT or MD)`);
}
