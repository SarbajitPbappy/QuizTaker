import { requireAdmin, ok, handle } from "@/lib/api";
import { gradeAllUngraded, sweepExpired } from "@/lib/attempts";

export const maxDuration = 300;

export async function POST(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const d = await requireAdmin(); if (d) return d;
  try {
    const { id } = await params;
    const closed = await sweepExpired(id);
    return ok({ closed, result: await gradeAllUngraded(id) });
  } catch (e) { return handle(e); }
}
