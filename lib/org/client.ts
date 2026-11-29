"use client";
import { failureKey, readFailureCode } from "@/lib/api-errors";

export interface OrgCallResult { ok: boolean; status: number; code: string | null; errors: Record<string, string[]>; data: unknown; earliestStart: string | null; blockers?: string[] }

/** Same-origin BFF call. Failure bodies are app-owned (status-keyed message, optional stable code, sanitized field errors). */
export async function orgCall(method: "GET" | "POST" | "PUT" | "DELETE", url: string, body?: unknown): Promise<OrgCallResult> {
  try {
    const res = await fetch(url, {
      method,
      credentials: "same-origin",
      headers: body !== undefined ? { "Content-Type": "application/json", Accept: "application/json" } : { Accept: "application/json" },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    let data: unknown = null;
    try { data = await res.json(); } catch { data = null; }
    const d = (data ?? {}) as { code?: unknown; errors?: unknown; earliest_start?: unknown };
    return {
      earliestStart: typeof d.earliest_start === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d.earliest_start) ? d.earliest_start : null,
      ok: res.ok, status: res.status, data,
      code: typeof d.code === "string" ? d.code : null,
      blockers: Array.isArray((d as { blockers?: unknown }).blockers) ? ((d as { blockers: unknown[] }).blockers).filter((b): b is string => typeof b === "string") : [],
      errors: typeof d.errors === "object" && d.errors !== null ? (d.errors as Record<string, string[]>) : {},
    };
  } catch {
    return { ok: false, status: 503, code: null, errors: {}, data: { message: "unavailable" }, earliestStart: null };
  }
}

/** Dictionary key for a failed call: a known organization refusal code wins, otherwise the generic status mapping. */
export function orgErrorKey(r: OrgCallResult, known: readonly string[]): string {
  if (r.code && known.includes(r.code)) return `org.errors.${r.code}`;
  return failureKey(r.status, readFailureCode(r.data), "forms.status403", "forms.unavailable");
}

export const ORG_ERROR_CODES = [
  "self_target", "position_not_deletable", "department_deleted", "capacity_full", "occupancy_incompatible", "capacity_below_occupancy", "code_taken", "position_archived", "position_not_archived", "parent_invalid", "parent_archived", "parent_unchanged", "org_cycle", "stale_parent",
  "use_reparent", "has_active_children", "body_not_assignable", "body_has_assignments", "employee_not_eligible", "duplicate_assignment", "primary_conflict",
  "acting_conflict", "placement_exists", "placement_overlap", "department_has_positions", "placement_type_invalid", "assignment_not_active", "same_employee", "assignment_not_ended", "assignment_not_reinstatable",
] as const;

export const REASON_MAX = 500;
export function reasonValid(v: string): boolean { const n = v.trim().length; return n <= REASON_MAX; /* UAT-05: optional, only the maximum applies */ }
