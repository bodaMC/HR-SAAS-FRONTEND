"use client";
import { orgCall, type OrgCallResult } from "@/lib/org/client";

export const PROJECT_ERRORS = ["forbidden", "not_found", "project_closed", "staffing_closed", "main_manager_seat_taken", "acting_manager_seat_taken", "preview_stale", "transition_not_allowed", "project_not_deletable", "self_management_change", "legacy_project_not_migrated", "parent_scope_closed", "scope_closed", "assignment_not_current", "already_restored", "employee_ineligible", "role_invalid", "account_ineligible", "scope_in_use", "invalid_date", "scope_filter_invalid"] as const;

export function pCall(method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: unknown): Promise<OrgCallResult> {
  return orgCall(method, `/api/projects${path}`, body);
}
/** Field-level codes the dictionary can word (projects.fieldErr.*). Anything else is shown through the generic validation message. */
export const FIELD_CODES = ["required", "invalid", "date", "max", "taken", "forbidden", "not_found", "reason_too_long", "confirmation_required", "employee_invalid", "invalid_date", "phases_discontinued", "scope_filter_invalid", "employee_ineligible", "account_ineligible", "code_taken", "code_invalid", "dates_order", "start_after_assignments", "before_project_start", "role_invalid", "scope_invalid", "scope_closed", "duplicate_assignment", "already_inherited", "main_manager_seat_taken", "acting_manager_seat_taken", "rows_limit", "children_decision_required", "status_invalid", "self_management_change", "replace_date_past", "replace_before_start", "replace_after_end", "replace_same_employee"] as const;
/** Dictionary key for one field error code, or null when the code has no dedicated wording. */
export function fieldErrKey(code: string | undefined): string | null {
  return code && (FIELD_CODES as readonly string[]).includes(code) ? `projects.fieldErr.${code}` : null;
}
/** Every field error of a 422 as dictionary keys (first code per field), in the order the backend listed them. */
export function fieldErrKeys(errors: Record<string, string[]>): string[] {
  return [...new Set(Object.values(errors).map((c) => fieldErrKey(c?.[0])).filter((k): k is string => k !== null))];
}
export function pErrorKey(r: OrgCallResult): string {
  if (r.code && (PROJECT_ERRORS as readonly string[]).includes(r.code)) return `projects.errors.${r.code}`;
  if (r.status === 422) return fieldErrKeys(r.errors)[0] ?? "projects.errors.validation";
  /* No answer (timeout or network): the change may or may not have been saved. Never present this as a plain failure or as success. */
  if (r.status === 503) return "projects.errors.unknownOutcome";
  if (r.status === 403) return "projects.errors.forbidden";
  return "projects.errors.generic";
}
export const STATUSES = ["draft", "active", "on_hold", "completed", "cancelled", "archived"] as const;
export interface Abilities { edit: boolean; change_status: boolean; archive: boolean; delete: boolean; manage_managers: boolean; manage_members: boolean; manage_structure: boolean; view_history: boolean; view_team: boolean; scopes?: { members: ScopeAbility; managers: ScopeAbility; structure: ScopeAbility; department_only?: boolean; managers_root?: boolean } }
export interface ScopeAbility { project: boolean; subproject_ids: number[]; phase_ids: number[] }
export interface ProjectBrief { id: number; code: string; name: string; name_ar: string | null; client: string | null; status: string | null; legacy: boolean; team_count?: number; start_date: string | null; end_date: string | null; main_manager?: { id: number; name: string } | null; manager_vacant?: boolean }
export interface TeamRow { id: number; employee: { id: number; name: string; department: string | null; job_title: string | null }; role: { id: number; name: string; name_ar: string | null; class: string }; scope_type: string; subproject_id: number | null; phase_id: number | null; starts_on: string; ends_on: string | null; status: string; is_current: boolean; is_scheduled: boolean; inherited?: boolean; state?: "current" | "scheduled" | "ended" | "cancelled" | "corrected"; scope?: { type: string; name: string | null; name_ar?: string | null; parent_name?: string | null }; end_cause?: string | null; notes?: string | null }
export const ASSIGNMENT_STATES = ["current", "scheduled", "ended", "cancelled", "corrected"] as const;
export function transitionsFor(status: string | null): string[] {
  switch (status) {
    case "draft": return ["activate", "cancel", "archive"];
    case "active": return ["hold", "complete", "cancel"];
    case "on_hold": return ["resume", "complete", "cancel"];
    case "completed": case "cancelled": return ["reopen", "archive"];
    case "archived": return ["unarchive"];
    default: return [];
  }
}
export function localName(locale: string, en: string, ar: string | null): string { return locale === "ar" && ar ? ar : en; }
