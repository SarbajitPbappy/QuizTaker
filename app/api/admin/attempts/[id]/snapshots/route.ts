import { guard, ok, fail } from "@/lib/api";
import { db } from "@/lib/db";
import { attemptFor } from "@/lib/access";
import { audit } from "@/lib/audit";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard();
  if (g.err) return g.err;
  const a = await attemptFor(g.admin, (await params).id);
  if (!a) return fail("Not found", 404);
  const snaps = await db.snapshot.findMany({ where: { attemptId: a.id }, orderBy: { createdAt: "asc" }, select: { id: true, createdAt: true } });
  return ok({ snapshots: snaps });
}

/** Delete a student's webcam photos (privacy). The attempt, answers and result stay. */
export async function DELETE(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard();
  if (g.err) return g.err;
  const a = await attemptFor(g.admin, (await params).id);
  if (!a) return fail("Not found", 404);
  const n = (await db.snapshot.deleteMany({ where: { attemptId: a.id } })).count;
  await db.attempt.update({ where: { id: a.id }, data: { snapshotCount: 0, lastSnapshotAt: null } });
  await audit(g.admin, "photos_deleted", a.student.studentId, `${n} photo(s) of ${a.exam.title}`);
  return ok({ deleted: n });
}
