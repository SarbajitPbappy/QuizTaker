import { requireAdmin, ok } from "@/lib/api";
import { db } from "@/lib/db";

export async function GET() {
  const d = await requireAdmin(); if (d) return d;
  const students = await db.student.findMany({ orderBy: { studentId: "asc" }, select: { id: true, studentId: true, name: true, email: true } });
  return ok({ students });
}
