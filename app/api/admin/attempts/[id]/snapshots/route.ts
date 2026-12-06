import { requireAdmin, ok } from "@/lib/api";
import { db } from "@/lib/db";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const d = await requireAdmin(); if (d) return d;
  const snaps = await db.snapshot.findMany({ where: { attemptId: (await params).id }, orderBy: { createdAt: "asc" }, select: { id: true, createdAt: true } });
  return ok({ snapshots: snaps });
}
