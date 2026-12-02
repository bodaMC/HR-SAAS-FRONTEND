import "server-only";
/**
 * Phase 4.1.C BFF plumbing for requests and approvals.
 *
 * Same shape as the Work Policies BFF: the Sanctum token stays in the HttpOnly cookie, only an allowlist of
 * path shapes and query keys is proxied, request bodies are rebuilt from a known field set, responses are never
 * cached, and every failure becomes an app-owned body. Raw backend text never crosses to the browser.
 */
import { NextResponse, type NextRequest } from "next/server";
import { fetchEligibility, mutateApi } from "@/lib/server/api";
import { isSameOriginRequest, readSessionCookie } from "@/lib/server/session";
import { sanitize422 } from "@/lib/server/validation-errors";

function json(body: unknown, status: number) {
  const res = NextResponse.json(body, { status });
  res.headers.set("Cache-Control", "no-store");
  return res;
}

const N = "[1-9]\\d{0,9}";
const re = (x: string) => new RegExp(`^${x}$`);
const TYPES = "(leave|permission|executive_leave|overtime|business_mission|midday_departure)";
const ACTION = "(approve|reject|cancel|reassign)";

/** Read shapes and the only query keys each one accepts. */
export const AP_READS: Record<string, readonly string[]> = {
  "leave-requests": ["status", "year", "employee_id", "page", "mine"],
  "permission-requests": ["status", "type", "date", "employee_id", "page", "mine"],
  "leave-types": ["all"],
  approvals: ["scope", "page", "request_type", "request_id"],
  "approval-routes": [],
  "approval-routes/suggest": ["request_type", "executive_position_id"],
  "approval-routes/employees": ["q"],
  "balance-reconciliation": ["request_type", "request_id"],
  "routing-preview": ["request_type", "employee_id", "project_id", "substitute_employee_id", "date"],
  "approver-candidates": ["q", "step_id", "date"],
  notifications: ["page"],
  employees: ["q", "per_page"],
  "me/projects": [],
};

export const AP_WRITES: Record<"POST" | "PUT", RegExp[]> = {
  POST: [
    re("leave-requests"),
    re(`leave-requests/${N}/${ACTION}`),
    re("permission-requests"),
    re(`permission-requests/${N}/${ACTION}`),
    re("leave-types"),
    re(`approval-workflows/${N}/resolve-legacy`),
    re("notifications/read-all"),
    re(`notifications/${N}/read`),
  ],
  PUT: [re(`approval-routes/${TYPES}`), re(`approval-workflows/executive-leave/${N}`), re(`leave-types/${N}`)],
};

/** Every field the approvals forms may send. Anything else is dropped before it reaches Laravel. */
export const AP_FIELDS = [
  "leave_type_id", "start_date", "end_date", "project_id", "reason", "substitute_employee_id", "alternative_approvers",
  "type", "date", "start_time", "end_time", "duration_hours",
  "step_id", "comments", "rejection_reason", "exceptional", "approver_employee_id",
  "confirm", "reminders_enabled", "reminder_after_hours", "reminder_repeat_hours", "steps", "source",
  "balance_resolution", "evidence", "usage", "employee_id", "executive_leave_recording", "attachment_url", "enabled",
  "department_id", "classification", "name", "code", "description", "is_paid", "deducts_from_annual_balance", "is_active", "accounting_category",
] as const;

const int = (x: unknown): number | null => (typeof x === "number" && Number.isInteger(x) && x > 0 ? x : null);

/** Nested bodies are rebuilt key by key; nothing else from the browser is forwarded. */
function cleanBody(raw: Record<string, unknown>): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const field of AP_FIELDS) {
    if (field in raw) clean[field] = raw[field];
  }
  if (Array.isArray(clean.alternative_approvers)) {
    clean.alternative_approvers = clean.alternative_approvers.slice(0, 10).map((x) => {
      const y = (x ?? {}) as Record<string, unknown>;
      return { step_order: int(y.step_order), employee_id: int(y.employee_id) };
    });
  }
  if (Array.isArray(clean.steps)) {
    clean.steps = clean.steps.slice(0, 10).map((x) => {
      const y = (x ?? {}) as Record<string, unknown>;
      return {
        source: typeof y.source === "string" ? y.source.slice(0, 40) : null,
        conditions: Array.isArray(y.conditions) ? y.conditions.slice(0, 4).filter((c): c is string => typeof c === "string" && /^[a-z_]{1,40}$/.test(c)) : ["always"],
        allow_alternative: y.allow_alternative === true,
        position_id: int(y.position_id),
        employee_id: int(y.employee_id),
      };
    });
  }
  if (Array.isArray(clean.usage)) {
    clean.usage = clean.usage.slice(0, 3).map((x) => {
      const y = (x ?? {}) as Record<string, unknown>;
      const changes: Record<string, number> = {};
      if (y.changes && typeof y.changes === "object") {
        for (const [field, value] of Object.entries(y.changes as Record<string, unknown>)) {
          if (/^[a-z_]{1,40}$/.test(field) && Number.isInteger(value) && (value as number) > 0) changes[field] = value as number;
        }
      }
      /* The corrected form states the documented amount; the backend maps it onto the right balance counter. */
      const amount = int(y.amount);
      const base = { bucket: typeof y.bucket === "string" ? y.bucket.slice(0, 20) : null, id: int(y.id) };
      /* An amount alone is the documented form: do not send an empty changes object next to it. */
      return Object.keys(changes).length === 0 && amount !== null ? { ...base, amount } : { ...base, changes, amount };
    });
  }
  return clean;
}

export async function apRead(req: NextRequest, segs: string[]): Promise<NextResponse> {
  const path = segs.join("/");
  const keys = AP_READS[path] ?? (/^(leave|permission)-requests\/[1-9]\d{0,9}$/.test(path) ? [] : undefined);
  if (!keys) return json({ message: "not_found" }, 404);
  const token = readSessionCookie(req);
  if (!token) return json({ message: "unauthenticated" }, 401);

  const qs = new URLSearchParams();
  for (const k of keys) {
    const v = req.nextUrl.searchParams.get(k);
    if (v !== null && v.length <= 100) qs.set(k, v);
  }
  const r = await fetchEligibility<unknown>(token, `/${path}${qs.toString() ? `?${qs}` : ""}`);
  if (r.status === null) return json({ message: "unavailable" }, 503);
  if (r.ok) return json(r.data, 200);
  if (r.status === 401) return json({ message: "session_expired" }, 401);
  if (r.status === 403) return json({ message: "forbidden" }, 403);
  if (r.status === 404) return json({ message: "not_found" }, 404);
  if (r.status === 409) return json({ message: "conflict" }, 409);
  if (r.status === 422) return json({ message: "validation", errors: {} }, 422);
  return json({ message: "unavailable" }, 503);
}

export async function apWrite(req: NextRequest, method: "POST" | "PUT", segs: string[]): Promise<NextResponse> {
  if (!isSameOriginRequest(req)) return json({ message: "untrusted_origin" }, 403);
  const path = segs.join("/");
  if (!AP_WRITES[method].some((r) => r.test(path))) return json({ message: "not_found" }, 404);
  const token = readSessionCookie(req);
  if (!token) return json({ message: "unauthenticated" }, 401);

  let body: Record<string, unknown> = {};
  try {
    /* A body-less POST (mark a notification read) is a valid call with no fields, not a malformed one. */
    const raw = await req.text();
    const parsed: unknown = raw.trim() === "" ? {} : JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return json({ message: "invalid_request" }, 400);
    body = cleanBody(parsed as Record<string, unknown>);
  } catch {
    return json({ message: "invalid_request" }, 400);
  }

  const r = await mutateApi(token, method, `/${path}`, body);
  if (r.status === null) return json({ message: "unavailable" }, 503);
  if (r.status === 422) {
    const sanitized = sanitize422(r.data, [...AP_FIELDS, "route"]);
    return sanitized ? json(sanitized, 422) : json({ message: "validation", errors: {} }, 422);
  }
  if (!r.ok) {
    if (r.status === 401) return json({ message: "session_expired" }, 401);
    if (r.status === 403) return json({ message: "forbidden" }, 403);
    if (r.status === 404) return json({ message: "not_found" }, 404);
    if (r.status === 409) return json({ message: "conflict" }, 409);
    if (r.status === 429) return json({ message: "rate_limited" }, 429);
    return json({ message: "unavailable" }, 503);
  }
  const data = (r.data as { data?: unknown } | null | undefined)?.data ?? null;
  return json({ ok: true, data }, 200);
}
