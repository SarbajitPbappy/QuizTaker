import { guard, ok, fail } from "@/lib/api";
import { db } from "@/lib/db";
import { attemptFor } from "@/lib/access";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard();
  if (g.err) return g.err;
  const a = await attemptFor(g.admin, (await params).id);
  if (!a) return fail("Not found", 404);
  const snaps = await db.snapshot.findMany({ where: { attemptId: a.id }, orderBy: { createdAt: "asc" }, select: { id: true, createdAt: true } });
  return ok({ snapshots: snaps });
}
