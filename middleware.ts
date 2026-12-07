import { NextResponse, type NextRequest } from "next/server";

/**
 * Maintenance switch for database moves. Set MAINTENANCE=1 and redeploy: every page and API call answers
 * "503 try again later" (so nothing can be written while data is being copied). /api/health stays up.
 */
export function middleware(req: NextRequest) {
  if (process.env.MAINTENANCE !== "1" || req.nextUrl.pathname.startsWith("/api/health")) return NextResponse.next();
  const headers = { "Retry-After": "300" };
  if (req.nextUrl.pathname.startsWith("/api/"))
    return NextResponse.json({ ok: false, error: "The site is briefly down for maintenance. Please try again in a few minutes." }, { status: 503, headers });
  return new NextResponse(
    '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Maintenance</title><body style="font-family:system-ui;max-width:480px;margin:15vh auto;padding:0 16px"><h1>Back in a few minutes</h1><p>QuizTaker is being upgraded. Your saved work is safe. Please try again shortly.</p></body>',
    { status: 503, headers: { ...headers, "content-type": "text/html; charset=utf-8" } },
  );
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
