import { guard, ok } from "@/lib/api";
import { db } from "@/lib/db";

export async function GET(req: Request) {
  const g = await guard("super");
  if (g.err) return g.err;
  const page = Math.max(1, Number(new URL(req.url).searchParams.get("page") ?? 1));
  const [logs, total] = await Promise.all([
    db.adminLog.findMany({ orderBy: { createdAt: "desc" }, skip: (page - 1) * 50, take: 50 }),
    db.adminLog.count(),
  ]);
  return ok({ logs, total, page });
}
