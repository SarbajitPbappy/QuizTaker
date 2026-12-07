import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { getAdmin, type AdminUser } from "./auth";

export const ok = (data: object = {}) => NextResponse.json({ ok: true, ...data });
export const fail = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });

type Guard = { admin: AdminUser; err?: undefined } | { admin?: undefined; err: NextResponse };

/** Use: const g = await guard(); if (g.err) return g.err; const admin = g.admin; */
export async function guard(role?: "super"): Promise<Guard> {
  const admin = await getAdmin();
  if (!admin) return { err: fail("Admin login required", 401) };
  if (role === "super" && admin.role !== "super") return { err: fail("Only a super admin can do this", 403) };
  return { admin };
}

export function handle(e: unknown) {
  if (e instanceof ZodError) return fail("Invalid input: " + e.issues.map((i) => i.path.join(".") + " " + i.message).join("; "));
  console.error(e);
  return fail(e instanceof Error ? e.message : "Server error", 500);
}

export const maskEmail = (e: string) => e.replace(/^(.).*(@.*)$/, "$1***$2");
