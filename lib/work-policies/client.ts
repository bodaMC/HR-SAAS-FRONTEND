"use client";
import { orgCall, type OrgCallResult } from "@/lib/org/client";

export function wpCall(method: "GET" | "POST" | "PUT", path: string, body?: unknown): Promise<OrgCallResult> {
  return orgCall(method, `/api/work-policies/${path}`, body);
}
/** Stable field codes the backend sends (lang/en/work_policies.php); each has app-owned wording in workPolicies.err.*. */
export const WP_CODES = ["required", "time_invalid", "number_invalid", "number_range", "option_invalid", "decimal_invalid", "multiplier_range", "date_invalid", "dates_order", "reason_too_long", "overlap", "retroactive_overlap", "temporary_overlap", "default_overlap", "kind_locked", "days_invalid", "earliest_after_start", "break_too_long", "overnight_not_supported", "temporary_not_default", "schedule_locked", "end_in_past", "schedule_in_use", "tiers_invalid", "tier_start", "tier_gap_or_overlap", "tier_open_not_last", "tier_range", "employees_required", "schedule_invalid", "schedule_inactive", "assignment_outside_schedule", "end_invalid", "hourly_only", "holiday_exists", "assignments_exceed", "tier_last_open", "holiday_started", "self_multiplier", "history_locked", "seasonal_not_assignable", "schedule_not_cancellable", "schedule_cancelled"] as const;
export function wpErrorKey(r: OrgCallResult): string {
  if (r.status === 422) {
    for (const codes of Object.values(r.errors)) {
      const c = codes?.[0];
      if (c && (WP_CODES as readonly string[]).includes(c)) return `workPolicies.err.${c}`;
    }
    return "workPolicies.err.validation";
  }
  if (r.status === 403) return "workPolicies.err.forbidden";
  if (r.status === 404) return "workPolicies.err.not_found";
  if (r.status === 503) return "workPolicies.err.unknownOutcome";
  return "workPolicies.err.generic";
}
export const DAYS = [0, 1, 2, 3, 4, 5, 6] as const;
export const DAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
export interface Schedule { id: number; name: string; name_ar: string | null; kind: "standard" | "temporary"; is_default: boolean; working_days: number[]; daily_minutes: number; start_time: string; attendance_type: "fixed" | "flexible"; earliest_start_time: string | null; break_minutes: number; official_end_time: string; earliest_departure_time: string | null; effective_from: string; effective_to: string | null; is_active: boolean; status: "upcoming" | "active" | "expired" | "cancelled"; locked: boolean }
export interface Opt { id: number; number: string; name: string }
