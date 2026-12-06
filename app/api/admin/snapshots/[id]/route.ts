import { requireAdmin, fail } from "@/lib/api";
import { db } from "@/lib/db";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const d = await requireAdmin(); if (d) return d;
  const s = await db.snapshot.findUnique({ where: { id: (await params).id } });
  if (!s) return fail("Not found", 404);
  return new Response(new Uint8Array(s.data), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600" } });
}
