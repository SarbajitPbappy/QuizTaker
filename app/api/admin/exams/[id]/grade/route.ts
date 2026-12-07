import { guard, ok, fail, handle } from "@/lib/api";
import { gradeAllUngraded, sweepExpired } from "@/lib/attempts";
import { examFor } from "@/lib/access";
import { audit } from "@/lib/audit";

export const maxDuration = 300;

export async function POST(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard();
  if (g.err) return g.err;
  try {
    const { id } = await params;
    if (!(await examFor(g.admin, id))) return fail("Exam not found", 404);
    const closed = await sweepExpired(id);
    const result = await gradeAllUngraded(id);
    await audit(g.admin, "graded_all", id, JSON.stringify(result));
    return ok({ closed, result });
  } catch (e) { return handle(e); }
}
