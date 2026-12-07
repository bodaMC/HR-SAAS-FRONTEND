import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { fetchEligibility, mutateApi, uploadAttendanceWorkbook } from "@/lib/server/api";
import { isSameOriginRequest, readSessionCookie } from "@/lib/server/session";

const id = "[1-9][0-9]{0,14}";
const uuid = "[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}";
const reads = new RegExp("^(daily|imports(?:/" + id + ")?|days/" + id + "|roster|mappings|previews/" + uuid + ")$");
const writes = new RegExp("^(previews(?:/" + uuid + "/(plan|apply))?|corrections/(preview|apply))$");
const codes = new Set([
  "unsupported_workbook", "workbook_limit", "invalid_workbook", "workbook_formula", "attendance_headers",
  "attendance_empty", "attendance_date_future", "preview_stale", "idempotency_conflict", "partial_required", "invalid_decision",
  "attendance_groups", "superseded_partial",
  "mapping_confirmation", "employee_ineligible", "correction_pair", "correction_resolution", "correction_reason",
  "proposal_superseded", "report_inactive", "replacement_report", "replacement_pending", "same_report_date", "source_name_required", "source_time_invalid",
]);
const previewFields = ["token", "plan_token", "request_key", "partial", "decisions", "groups_confirmed"] as const;
const correctionFields = ["token", "state", "request_key", "reason", "action", "employee", "date", "field", "current",
  "value", "pending", "proposal", "previous", "report", "new_date", "date_confirmed", "replacement", "source_row", "target", "resolution", "clock_in", "clock_out"] as const;
const queryKeys = ["date", "q", "status", "department_id", "page"] as const;

function json(body: unknown, status: number, retryAfter?: string | null) {
  const response = NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
  if (retryAfter) response.headers.set("Retry-After", retryAfter);
  return response;
}

async function boundedRequest(req: NextRequest, limit: number): Promise<Response | null> {
  if (!req.body || Number(req.headers.get("content-length")) > limit) return null;
  const reader = req.body.getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    parts.push(new Uint8Array(value));
  }
  return new Response(new Blob(parts), { headers: { "Content-Type": req.headers.get("content-type") ?? "" } });
}

export async function attendanceBff(req: NextRequest, segments: string[]) {
  const endpoint = segments.join("/");
  const post = req.method === "POST";
  if (!(post ? writes : reads).test(endpoint)) return json({ code: "not_found" }, 404);
  if (post && !isSameOriginRequest(req)) return json({ code: "untrusted_origin" }, 403);
  const token = readSessionCookie(req);
  if (!token) return json({ code: "session_expired" }, 401);
  const path = "/attendance/" + endpoint;
  let result;
  if (!post) {
    const query = new URLSearchParams();
    for (const key of queryKeys) {
      const value = req.nextUrl.searchParams.get(key);
      if (value !== null && value.length <= 100) query.set(key, value);
    }
    result = await fetchEligibility(token, path + "?" + query.toString());
  } else if (endpoint === "previews") {
    try {
      const bounded = await boundedRequest(req, 2 * 1024 * 1024 + 8192);
      if (!bounded) return json({ code: "workbook_limit" }, 413);
      const input = await bounded.formData();
      const file = input.get("file");
      if (!(file instanceof File) || file.size > 2 * 1024 * 1024) return json({ code: "workbook_limit" }, 422);
      const form = new FormData();
      form.set("file", file);
      for (const key of ["date", "date_confirmed", "full_company"]) {
        const value = input.get(key);
        if (typeof value === "string" && value.length <= 16) form.set(key, value);
      }
      result = await uploadAttendanceWorkbook(token, form);
    } catch {
      return json({ code: "invalid_workbook" }, 422);
    }
  } else {
    try {
      const bounded = await boundedRequest(req, 256 * 1024);
      if (!bounded) return json({ code: "validation" }, 413);
      const input = await bounded.json();
      if (!input || typeof input !== "object" || Array.isArray(input)) return json({ code: "validation" }, 422);
      const fields = endpoint.startsWith("corrections/") ? correctionFields : previewFields;
      const body = Object.fromEntries(fields.filter((key) => key in input).map((key) => [key, input[key]]));
      result = await mutateApi(token, "POST", path, body);
    } catch {
      return json({ code: "validation" }, 422);
    }
  }
  if (result.ok) return json({ data: (result.data as { data?: unknown } | null)?.data ?? null }, result.status);
  const status = result.status;
  const code = (result.data as { code?: unknown } | null)?.code;
  if (typeof code === "string" && codes.has(code) && (status === 409 || status === 422)) {
    const row = (result.data as { row?: unknown }).row;
    return json({ code, ...(typeof row === "number" ? { row } : {}) }, status);
  }
  if (status === 401) return json({ code: "session_expired" }, 401);
  if (status === 403) return json({ code: "forbidden" }, 403);
  if (status === 404) return json({ code: "not_found" }, 404);
  if (status === 422) return json({ code: "validation" }, 422);
  if (status === 429) return json({ code: "rate_limited" }, 429, result.retryAfter);
  return json({ code: "unavailable" }, 503);
}
