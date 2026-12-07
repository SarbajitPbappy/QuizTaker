import { ok } from "@/lib/api";
import { clearAdminCookie } from "@/lib/auth";

export async function POST() {
  await clearAdminCookie();
  return ok();
}
