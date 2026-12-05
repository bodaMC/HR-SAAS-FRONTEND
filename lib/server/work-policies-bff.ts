import "server-only";
/**
 * Phase 3.6 BFF plumbing for Work Policies. The Sanctum token stays in the HttpOnly cookie. Only an allowlist of path shapes and methods is proxied,
 * query keys are whitelisted, bodies are cut to a known field list, responses are never cached, and failures become app-owned bodies.
 */
import { NextResponse, type NextRequest } from "next/server";
import { handleMutation } from "@/lib/server/bff";
import { fetchEligibility } from "@/lib/server/api";
import { readSessionCookie } from "@/lib/server/session";

function json(body: unknown, status: number) {
  const res = NextResponse.json(body, { status });
  res.headers.set("Cache-Control", "no-store");
  return res;
}
const N = "[1-9]\\d{0,9}";
const re = (x: string) => new RegExp(`^${x}$`);
const TYPES = "(lateness|overtime|midday|hourly)";
export const WP_READS = [re("balance"), re("schedules"), re(`policies/${TYPES}`), re("assignments"), re("holidays"), re("employees"), re("resolve"), re("context"), re(`employees/${N}/settings`), re("ramadan-readiness")];
export const WP_WRITES: Record<"POST" | "PUT", RegExp[]> = {
  POST: [re("balance/presets"), re(`balance/presets/${N}/(apply|upgrade)`), re(`balance/versions/${N}/(cancel|correct|end)`), re(`policies/${TYPES}/${N}/(correct|end|cancel)`), re("schedules"), re(`policies/${TYPES}`), re("assignments"), re(`assignments/${N}/(end|cancel)`), re("holidays"), re("ramadan-impact"), re(`employees/${N}/(payment-basis|overtime-multiplier)`), re(`employees/${N}/(payment-basis|overtime-multiplier)/${N}/cancel`)],
  PUT: [re(`balance/presets/${N}`), re(`schedules/${N}`), re(`holidays/${N}`)],
};
export const WP_FIELDS = [
  "key", "template_key", "duplicate_id", "rules", "confirm", "retrospective", "preset_id", "acknowledge_coverage_gap", "preview_fingerprint",
  "name", "name_ar", "kind", "is_default", "working_days", "daily_minutes", "start_time", "attendance_type", "earliest_start_time", "break_minutes", "effective_from", "effective_to", "is_active",
  "allowance_minutes", "include_morning_lateness", "include_early_departure", "late_stay_compensates", "multiplier_applies_to", "tiers",
  "min_minutes", "rounding_interval_minutes", "rounding_method", "requires_authorization", "dayoff_earliest_start", "holiday_earliest_start", "allow_manual_reduction", "comp_min_minutes", "comp_rounding_interval_minutes", "comp_rounding_method",
  "settlement_order", "rejected_counts_in_lateness", "employee_ids", "work_schedule_id", "payment_basis", "hourly_eligible_start", "multiplier", "reason", "start_date", "end_date", "id",
  /* R14/D08: the holiday/ramadan form's tentative-vs-confirmed choice. The backend validates the value, sets confirmed_at and
     confirmed_by itself from the authenticated actor, and audits the change; the browser can never supply those timestamps. */
  "confirmation_status",
] as const;
const QUERY = ["q", "employee_id", "date", "page", "per_page"];

export async function wpRead(req: NextRequest, segs: string[]): Promise<NextResponse> {
  const p = segs.join("/");
  if (!WP_READS.some((r) => r.test(p))) return json({ message: "not_found" }, 404);
  const token = readSessionCookie(req);
  if (!token) return json({ message: "unauthenticated" }, 401);
  const qs = new URLSearchParams();
  for (const k of QUERY) {
    const v = req.nextUrl.searchParams.get(k);
    if (v !== null && v.length <= 100) qs.set(k, v);
  }
  const r = await fetchEligibility<unknown>(token, `/work-policies/${p}${qs.toString() ? `?${qs}` : ""}`);
  if (r.status === null) return json({ message: "unavailable" }, 503);
  if (r.ok) return json(r.data, 200);
  if (r.status === 401) return json({ message: "session_expired" }, 401);
  if (r.status === 403) return json({ message: "forbidden" }, 403);
  if (r.status === 404) return json({ message: "not_found" }, 404);
  if (r.status === 422) return json({ message: "validation", errors: {} }, 422);
  return json({ message: "unavailable" }, 503);
}

export async function wpWrite(req: NextRequest, method: "POST" | "PUT", segs: string[]): Promise<NextResponse> {
  const p = segs.join("/");
  if (!WP_WRITES[method].some((r) => r.test(p)) && !(method === "POST" && re(`balance/presets/${N}/remove`).test(p))) return json({ message: "not_found" }, 404);
  return handleMutation(req, method, `/work-policies/${p}`, WP_FIELDS, { rbacCodes: true, envelope: true });
}
