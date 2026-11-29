import "server-only";
/**
 * Same-origin BFF mutation plumbing for Phase 3 write routes.
 *
 * - Mutations only proceed for same-origin requests (CSRF/trusted-origin
 *   policy preserved from Phase 2 session helpers).
 * - The Sanctum token is read from the HttpOnly session cookie and never
 *   exposed to the browser; responses are never cached.
 * - ALL upstream failure bodies are sanitized to app-owned status-keyed
 *   messages (401/403/404/409/429 preserved, Retry-After kept on 429;
 *   everything else, including an unreachable backend, surfaces as a
 *   generic 503). No raw backend text ever crosses to the browser.
 * - Mutation success bodies are minimized and validated before forwarding
 *   ({data:{id}} with a positive-integer id for create/update,
 *   {message:"ok"} for delete).
 */
import { NextResponse, type NextRequest } from "next/server";
import { mutateApi } from "@/lib/server/api";
import { isSameOriginRequest, readSessionCookie } from "@/lib/server/session";
import { sanitize422 } from "@/lib/server/validation-errors";

function json(body: unknown, status: number, retryAfter?: string | null) {
  const res = NextResponse.json(body, { status });
  res.headers.set("Cache-Control", "no-store");
  if (retryAfter) res.headers.set("Retry-After", retryAfter);
  return res;
}

/** App-owned failure bodies keyed by status: raw backend text (SQL errors,
 * stack traces, policy messages) never crosses to the browser. Retry-After
 * is preserved on 429. */
function failureBody(status: number): { body: Record<string, string>; status: number } {
  if (status === 401) return { body: { message: "session_expired" }, status: 401 };
  if (status === 403) return { body: { message: "forbidden" }, status: 403 };
  if (status === 404) return { body: { message: "not_found" }, status: 404 };
  if (status === 409) return { body: { message: "conflict" }, status: 409 };
  if (status === 429) return { body: { message: "rate_limited" }, status: 429 };
  return { body: { message: "unavailable" }, status: 503 };
}

/** Stable RBAC refusal codes that may cross to the browser (code only, never raw backend text). */
export const RBAC_CODES: readonly string[] = [
  "delegation_exceeded", "role_protected", "role_in_use", "self_assignment", "self_escalation",
  "last_administrator", "invalid_target", "invalid_role", "forbidden", "not_found",
  // Phase 3.4 organization refusals
  "self_target", "position_not_deletable", "department_deleted", "capacity_full", "occupancy_incompatible", "capacity_below_occupancy", "code_taken", "position_archived", "position_not_archived", "parent_invalid", "parent_archived", "parent_unchanged", "org_cycle", "stale_parent",
  "use_reparent", "has_active_children", "body_not_assignable", "body_has_assignments", "employee_not_eligible", "duplicate_assignment", "primary_conflict",
  "acting_conflict", "placement_exists", "placement_overlap", "department_has_positions", "placement_type_invalid", "assignment_not_active", "same_employee", "assignment_not_ended", "assignment_not_reinstatable",
  "assignment_not_correctable", "placement_conflict", "resolution_required", "resolution_invalid", "children_resolution_required",
  // Phase 3.5 project refusals
  "project_closed", "legacy_project_not_migrated", "staffing_closed", "transition_not_allowed", "preview_stale", "project_not_deletable", "project_removal_preview_required",
  "effective_dated_assignment_required", "main_manager_seat_taken", "acting_manager_seat_taken", "self_management_change", "assignment_not_current", "role_class_locked", "scope_in_use", "scope_closed", "parent_scope_closed", "invalid_date", "scope_filter_invalid",
];

const isInt = (x: unknown): x is number => typeof x === "number" && Number.isInteger(x);
const isDate = (x: unknown): x is string => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x);

/** UAT-03/04: the structured conflict description is rebuilt field by field from the backend body. Unknown keys and free text never cross. */
export function sanitizeConflict(d: unknown): Record<string, unknown> | null {
  const o = d as { position_id?: unknown; occupancy_type?: unknown; capacity?: unknown; current_primary?: unknown; conflicts?: unknown } | null | undefined;
  if (!o || !Array.isArray(o.conflicts) || !isInt(o.position_id)) return null;
  const types = ["primary", "acting", "deputy"], states = ["active", "scheduled", "ended", "cancelled"], acts = ["end", "void", "correct", "reinstate"];
  const conflicts = o.conflicts.slice(0, 50).flatMap((c) => {
    const x = c as Record<string, unknown>;
    if (!isInt(x.assignment_id) || !isInt(x.employee_id) || !types.includes(String(x.type)) || !states.includes(String(x.status)) || !isDate(x.starts_on)) return [];
    return [{
      assignment_id: x.assignment_id, employee_id: x.employee_id, employee_name: typeof x.employee_name === "string" ? x.employee_name.slice(0, 200) : null,
      employee_number: typeof x.employee_number === "string" ? x.employee_number.slice(0, 50) : null, type: x.type, status: x.status, starts_on: x.starts_on,
      ends_on: isDate(x.ends_on) ? x.ends_on : null, end_cause: typeof x.end_cause === "string" ? x.end_cause.slice(0, 40) : null,
      actions: Array.isArray(x.actions) ? x.actions.filter((a): a is string => typeof a === "string" && acts.includes(a)) : [],
    }];
  });
  return { position_id: o.position_id, occupancy_type: o.occupancy_type === "multiple" ? "multiple" : "single", capacity: isInt(o.capacity) ? o.capacity : null, current_primary: isInt(o.current_primary) ? o.current_primary : 0, conflicts };
}

export async function handleMutation(
  req: NextRequest,
  method: "POST" | "PUT" | "DELETE",
  path: string,
  allowedFields: readonly string[],
  opts: { rbacCodes?: boolean; scopeEnvelope?: boolean; envelope?: boolean } = {},
): Promise<NextResponse> {
  if (!isSameOriginRequest(req)) {
    /* Distinct code: an untrusted/mismatched origin (for example Production
     * Mode on plain http://localhost without ORBIT_ALLOW_INSECURE_LOCAL_ORIGIN)
     * is a configuration problem, never reported as a permission denial. The
     * check itself is unchanged. */
    return json({ message: "untrusted_origin" }, 403);
  }
  const token = readSessionCookie(req);
  if (!token) {
    return json({ message: "unauthenticated" }, 401);
  }
  let body: unknown;
  if (method !== "DELETE") {
    try {
      const parsed: unknown = await req.json();
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        return json({ message: "invalid_request" }, 400);
      }
      // Strip anything outside the form-request field set (never forward
      // company_id, non-writable flags, or unknown keys).
      const clean: Record<string, unknown> = {};
      for (const field of allowedFields) {
        if (field in (parsed as Record<string, unknown>)) {
          clean[field] = (parsed as Record<string, unknown>)[field];
        }
      }
      /* UAT-02 nested decisions: rebuilt with only the keys the backend reads. */
      if (Array.isArray(clean.resolutions)) {
        clean.resolutions = clean.resolutions.slice(0, 200).map((x) => {
          const y = (x ?? {}) as Record<string, unknown>;
          return { assignment_id: y.assignment_id, action: y.action, ...(y.target_position_id !== undefined ? { target_position_id: y.target_position_id } : {}) };
        });
      }
      /* Phase 3.5 nested bodies are rebuilt key by key; anything else (for example an allocation field) never crosses. */
      if (Array.isArray(clean.assignments)) {
        const keys = ["employee_id", "project_role_id", "scope_type", "subproject_id", "phase_id", "starts_on", "ends_on", "notes"];
        clean.assignments = clean.assignments.slice(0, 200).map((x) => Object.fromEntries(keys.filter((k) => k in ((x ?? {}) as object)).map((k) => [k, (x as Record<string, unknown>)[k]])));
      }
      if (Array.isArray(clean.items)) {
        clean.items = clean.items.slice(0, 50).map((x) => ({ code: (x as Record<string, unknown>)?.code, name: (x as Record<string, unknown>)?.name, name_ar: (x as Record<string, unknown>)?.name_ar ?? null }));
      }
      if (Array.isArray(clean.restore_assignment_ids)) clean.restore_assignment_ids = clean.restore_assignment_ids.slice(0, 200);
      if ("children" in clean) {
        const c = (clean.children ?? {}) as Record<string, unknown>;
        clean.children = { parent_id: c.parent_id ?? null };
      }
      body = clean;
    } catch {
      return json({ message: "invalid_request" }, 400);
    }
  }
  const r = await mutateApi(token, method, path, body);
  if (r.status === null) {
    return json({ message: "unavailable" }, 503);
  }
  if (opts.rbacCodes && (r.status === 403 || r.status === 404 || r.status === 409 || r.status === 422)) {
    const code = (r.data as { code?: unknown } | null | undefined)?.code;
    if (typeof code === "string" && RBAC_CODES.includes(code)) {
      const f = failureBody(r.status ?? 500);
      /* Only a strict calendar date may accompany a refusal (earliest available start); nothing else from the backend body crosses. */
      const es = (r.data as { earliest_start?: unknown } | null | undefined)?.earliest_start;
      const extra = typeof es === "string" && /^\d{4}-\d{2}-\d{2}$/.test(es) ? { earliest_start: es } : {};
      const conflict = sanitizeConflict(r.data);
      /* Blocker tokens (why a removal or deletion is refused) cross only as strict lower-case tokens. */
      const bl = (r.data as { blockers?: unknown } | null | undefined)?.blockers;
      const tokens = typeof bl === "string" ? bl.split(",").filter((t) => /^[a-z_]{1,40}$/.test(t)).slice(0, 10) : [];
      return json({ ...f.body, code, ...extra, ...(tokens.length ? { blockers: tokens } : {}), ...(conflict ?? {}) }, f.status);
    }
  }
  if (r.status === 422) {
    const sanitized = sanitize422(r.data, allowedFields);
    if (sanitized) return json(sanitized, 422);
    return json({ message: "validation", errors: {} }, 422);
  }
  if (!r.ok) {
    const f = failureBody(r.status ?? 500);
    return json(f.body, f.status, r.retryAfter);
  }
  /* Success bodies are minimized and shape-checked: a mutation response is
   * only trustworthy if it carries the resource envelope with a usable id
   * (POST/PUT), and DELETE needs no body at all. A malformed success is
   * reported as unavailable instead of leaking unknown content. */
  if (method === "DELETE") {
    return json({ message: "ok" }, 200);
  }
  if (opts.envelope) {
    /* Phase 3.5 project responses (previews, detail, created ids) are the backend's own minimized projection; only the data envelope crosses. */
    const d = (r.data as { data?: unknown; message?: unknown } | null | undefined) ?? {};
    return json({ data: d.data ?? null, ...(typeof d.message === "string" ? { message: d.message.slice(0, 40) } : {}) }, r.status ?? 200);
  }
  if (opts.scopeEnvelope) {
    /* Manager-scope response has no id: only the strict {scope, department_ids} shape crosses. */
    const sd = (r.data as { data?: { scope?: unknown; department_ids?: unknown } } | null | undefined)?.data;
    const okScope = sd && (sd.scope === "none" || sd.scope === "own" || sd.scope === "all" || sd.scope === "departments") && Array.isArray(sd.department_ids) && sd.department_ids.every((x) => Number.isInteger(x));
    if (!okScope) return json({ message: "unavailable" }, 503);
    return json({ data: { scope: sd.scope, department_ids: sd.department_ids } }, 200);
  }
  const data = r.data as { data?: { id?: unknown } } | null | undefined;
  const id = data?.data?.id;
  /* Resource ids are positive integers per the contract; anything else is
   * a malformed success and must not cross to the browser. */
  if (typeof id !== "number" || !Number.isInteger(id) || id <= 0) {
    return json({ message: "unavailable" }, 503);
  }
  /* UAT-02: a position removal reports how it was applied (erased or removed with history) and the counts. Strictly typed, nothing else. */
  const sub = (r.data as { data?: { mode?: unknown; summary?: Record<string, unknown> } } | null | undefined)?.data;
  const mode = sub?.mode === "deleted" || sub?.mode === "removed" ? sub.mode : undefined;
  const summary = mode && sub?.summary ? Object.fromEntries(["voided", "ended", "moved", "children_reparented"].filter((k) => isInt(sub.summary?.[k])).map((k) => [k, sub.summary?.[k]])) : undefined;
  return json({ data: { id, ...(mode ? { mode, summary } : {}) } }, r.status ?? 200);
}
