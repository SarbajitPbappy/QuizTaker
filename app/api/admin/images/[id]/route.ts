import { guard, fail } from "@/lib/api";
import { db } from "@/lib/db";
import { attemptFor } from "@/lib/access";

/** A teacher (of that exam) or a super admin views one handwritten-answer photo. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard();
  if (g.err) return g.err;
  const img = await db.answerImage.findUnique({ where: { id: (await params).id } });
  if (!img || !(await attemptFor(g.admin, img.attemptId))) return fail("Not found", 404);
  return new Response(new Uint8Array(img.data), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600" } });
}
