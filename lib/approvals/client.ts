"use client";
/**
 * Phase 4.1.C client calls and the dictionary mapping for their failures.
 *
 * Every call goes through the same-origin BFF (`/api/approvals/...`), so the browser never holds the API token and
 * never sees raw backend text. A stable code from the backend wins over the generic status mapping.
 */
import { orgCall, type OrgCallResult } from "@/lib/org/client";

export const apCall = (method: "GET" | "POST" | "PUT", path: string, body?: unknown): Promise<OrgCallResult> =>
  orgCall(method, `/api/approvals/${path}`, body);

/** Codes the approvals backend sends per field (lang/{en,ar}/approvals.php). */
export const AP_ERROR_CODES = [
  "step_selection_required", "step_not_current",
  "cancellation_reason_required", "substitute_department_ineligible",
  "request_type_unknown", "executive_leave_has_no_steps", "steps_required", "position_required", "employee_required",
  "substitute_not_allowed", "conditions_invalid", "zero_working_days", "alternative_ineligible", "route_changed", "scope_unknown",
  "project_not_assigned", "project_unavailable", "missing_project", "project_approval_required",
  "project_step_required", "administrative_has_project_step", "route_substitute_required", "route_direct_manager_required", "route_executive_required",
  "no_employee_record", "casual_max_consecutive", "casual_quota_exceeded", "annual_balance_insufficient",
  "permission_min_normal", "permission_min_other", "permission_allowance_exceeded", "compensatory_balance_insufficient",
  "permission_exceeds_half_day", "permission_ramadan",
] as const;

/** Dictionary key for a failed call. Field codes are carried inside `errors` by the BFF. */
export function apErrorKey(r: OrgCallResult): string {
  if (r.code && (AP_ERROR_CODES as readonly string[]).includes(r.code)) return `approvals.err.${r.code}`;
  for (const messages of Object.values(r.errors ?? {})) {
    for (const code of messages ?? []) {
      if ((AP_ERROR_CODES as readonly string[]).includes(code)) return `approvals.err.${code}`;
    }
  }
  if (r.status === 422) return "approvals.err.validation";
  if (r.status === 401) return "approvals.err.session";
  if (r.status === 403) return "approvals.err.forbidden";
  if (r.status === 404) return "approvals.err.not_found";
  if (r.status === 409) return "approvals.err.conflict";
  if (r.status === 429) return "approvals.err.rate_limited";
  return "approvals.err.generic";
}

/** The first field code for one field, so a control can show its own message. */
export function fieldCode(r: OrgCallResult, field: string): string | null {
  const codes = r.errors?.[field] ?? [];
  for (const code of codes) {
    if ((AP_ERROR_CODES as readonly string[]).includes(code)) return `approvals.err.${code}`;
  }
  return codes.length > 0 ? "approvals.err.validation" : null;
}

/** Every field's own message key, so one rejected field never paints another one. */
export function fieldKeys(r: OrgCallResult): Record<string, string> {
  const out: Record<string, string> = {};
  for (const field of Object.keys(r.errors ?? {})) {
    const key = fieldCode(r, field);
    if (key) out[field] = key;
  }
  return out;
}

export const STATUS_KEY = (status: string) => `approvals.status.${status}`;
export const SOURCE_KEY = (source: string) => `approvals.sources.${source}`;
export const CONDITION_KEY = (condition: string) => `approvals.conditions.${condition}`;
export const ISSUE_KEY = (issue: string) => `approvals.issues.${issue}`;
export const PILL: Record<string, string> = { pending: "warning", approved: "success", rejected: "danger", cancelled: "muted", skipped: "muted" };
