import { ok } from "@/lib/api";
import { clearStudentCookie } from "@/lib/auth";

export async function POST() {
  await clearStudentCookie();
  return ok();
}
