import { ok } from "@/lib/api";
import { clearCookies } from "@/lib/auth";
export async function POST() { await clearCookies(); return ok(); }
