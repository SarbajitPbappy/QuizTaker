import { guard, fail } from "@/lib/api";
import { db } from "@/lib/db";
import { attemptFor } from "@/lib/access";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard();
  if (g.err) return g.err;
  const s = await db.snapshot.findUnique({ where: { id: (await params).id } });
  if (!s || !(await attemptFor(g.admin, s.attemptId))) return fail("Not found", 404); // also hides other teachers' photos
  return new Response(new Uint8Array(s.data), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600" } });
}
