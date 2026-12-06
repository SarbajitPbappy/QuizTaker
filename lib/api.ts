import { NextResponse } from "next/server";
import { isAdmin } from "./auth";
import { ZodError } from "zod";

export const ok = (data: object = {}) => NextResponse.json({ ok: true, ...data });
export const fail = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });

export async function requireAdmin(): Promise<NextResponse | null> {
  return (await isAdmin()) ? null : fail("Admin login required", 401);
}

export function handle(e: unknown) {
  if (e instanceof ZodError) return fail("Invalid input: " + e.issues.map((i) => i.path.join(".") + " " + i.message).join("; "));
  console.error(e);
  return fail(e instanceof Error ? e.message : "Server error", 500);
}

export const maskEmail = (e: string) => e.replace(/^(.).*(@.*)$/, "$1***$2");
