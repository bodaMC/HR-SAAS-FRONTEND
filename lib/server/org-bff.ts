import "server-only";
/**
 * Phase 3.4 BFF plumbing for organization reads that the browser needs after page load (side panel, editor detail, history, employee picker).
 * Same rules as lib/server/bff.ts: the Sanctum token stays in the HttpOnly cookie, only an allowlist of read paths is proxied, responses are never
 * cached, and failures become app-owned status-keyed bodies (never raw backend text).
 */
import { NextResponse, type NextRequest } from "next/server";
import { fetchEligibility, fetchOrg } from "@/lib/server/api";
import { readSessionCookie } from "@/lib/server/session";

function json(body: unknown, status: number) {
  const res = NextResponse.json(body, { status });
  res.headers.set("Cache-Control", "no-store");
  return res;
}

export const ID = /^[1-9]\d*$/;

export async function handleOrgRead(req: NextRequest, path: string): Promise<NextResponse> {
  const token = readSessionCookie(req);
  if (!token) return json({ message: "unauthenticated" }, 401);
  const r = await fetchOrg<unknown>(token, path);
  if (r.status === null) return json({ message: "unavailable" }, 503);
  if (r.ok) return json(r.data, 200);
  if (r.status === 401) return json({ message: "session_expired" }, 401);
  if (r.status === 403) return json({ message: "forbidden" }, 403);
  if (r.status === 404) return json({ message: "not_found" }, 404);
  if (r.status === 429) return json({ message: "rate_limited" }, 429);
  return json({ message: "unavailable" }, 503);
}

const QUERY_KEYS: Record<string, readonly string[]> = {
  "/job-titles/eligible": ["department_id"],
  "/job-titles/compatibility-report": [],
  "/employees/manager-candidates": ["department_id", "employee_id", "q"],
  "/employees/manager-compatibility-report": [],
};

/** Read-only proxy for the V3 eligibility endpoints. Only known paths and whitelisted query keys are forwarded. */
export async function handleEligibilityRead(req: NextRequest, path: keyof typeof QUERY_KEYS | `/employees/${number}/manager-scope`): Promise<NextResponse> {
  const token = readSessionCookie(req);
  if (!token) return json({ message: "unauthenticated" }, 401);
  const allowed = QUERY_KEYS[path as string] ?? [];
  const qs = new URLSearchParams();
  for (const k of allowed) {
    const v = req.nextUrl.searchParams.get(k);
    if (v !== null && v.length <= 100) qs.set(k, v);
  }
  const r = await fetchEligibility<unknown>(token, `${path}${qs.toString() ? `?${qs}` : ""}`);
  if (r.status === null) return json({ message: "unavailable" }, 503);
  if (r.ok) return json(r.data, 200);
  if (r.status === 401) return json({ message: "session_expired" }, 401);
  if (r.status === 403) return json({ message: "forbidden" }, 403);
  if (r.status === 404) return json({ message: "not_found" }, 404);
  if (r.status === 422) return json({ message: "invalid_request" }, 422);
  return json({ message: "unavailable" }, 503);
}
