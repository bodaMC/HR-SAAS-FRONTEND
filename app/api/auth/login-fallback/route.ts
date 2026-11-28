import { NextResponse, type NextRequest } from "next/server";

/**
 * Safe native fallback for the sign-in form (FINAL-V3 security fix).
 *
 * The form carries method="post" and this action so that a browser that has not yet hydrated, or has JavaScript disabled or broken, never
 * sends the e-mail and password in the URL query string (where they would reach the address bar, history, proxy and server logs).
 *
 * This route deliberately does NOT read the request body and does NOT sign anyone in: authentication only happens through the same-origin
 * JSON route /api/auth/login that the script-enabled form uses (origin checks unchanged). The visitor is redirected back to the sign-in
 * page with a notice. The credentials are never parsed, logged, echoed or forwarded.
 */
// A relative Location keeps the visitor on whatever public origin they used (reverse proxies make req.url unreliable).
function back(_req: NextRequest) {
  return new NextResponse(null, { status: 303, headers: { Location: "/login?notice=script-required", "Cache-Control": "no-store" } });
}

export async function POST(req: NextRequest) {
  return back(req);
}

export async function GET(req: NextRequest) {
  return back(req);
}
