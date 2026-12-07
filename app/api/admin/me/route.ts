import { guard, ok } from "@/lib/api";

export async function GET() {
  const g = await guard();
  if (g.err) return g.err;
  return ok({ admin: g.admin });
}
