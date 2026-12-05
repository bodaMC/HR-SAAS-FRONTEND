import "server-only";
/**
 * Phase 4.1.C BFF plumbing for requests and approvals.
 *
 * Same shape as the Work Policies BFF: the Sanctum token stays in the HttpOnly cookie, only an allowlist of
 * path shapes and query keys is proxied, request bodies are rebuilt from a known field set, responses are never
 * cached, and every failure becomes an app-owned body. Raw backend text never crosses to the browser.
 */
import { NextResponse, type NextRequest } from "next/server";
import { fetchEligibility, mutateApi, uploadBalanceWorkbook } from "@/lib/server/api";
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
  balances: ["employee_id", "year"],
  "balances/employees": ["q"],
  "balances/exceptions": ["year"],
  "balances/cutover": [],
  "balances/review-items": ["status"],
  "balances/imports": [],
  "balances/imports/employees": ["q"],
  /* UAT-09: the conversion screen reads the ratio in force, the balance and the history. */
  "compensatory-conversions": ["employee_id", "year"],
  /* The GET shape stays for callers that cannot POST; it carries no evidence reference, so it previews as ambiguous. */
  "balances/leave-preview": ["employee_id", "leave_type_id", "start_date", "end_date", "special_event_date"],
  "leave-requests": ["status", "year", "employee_id", "page", "mine"],
  "permission-requests": ["status", "type", "date", "employee_id", "page", "mine"],
  "leave-types": ["all"],
  approvals: ["scope", "page", "request_type", "request_id"],
  "approval-routes": [],
  "approval-routes/suggest": ["request_type", "executive_position_id"],
  "approval-routes/employees": ["q"],
  "balance-reconciliation": ["request_type", "request_id"],
  "routing-preview": ["request_type", "employee_id", "project_id", "substitute_employee_id", "leave_type_id", "date"],
  "approver-candidates": ["q", "step_id", "date"],
  notifications: ["page"],
  employees: ["q", "per_page"],
  "me/projects": [],
};

export const AP_WRITES: Record<"POST" | "PUT", RegExp[]> = {
  POST: [
    re(`approval-routes/${N}/retire`),
    re("balances/(grants|adjustments|qualifications|qualification-corrections|sick-settlement-corrections)"),
    re("balances/(counter-adjustments|end-service|imports|debt|reconcile-rates)"),
    re("balances/worked-time"),
    /* V6 (V5-03): the leave preview is read with a POST so its private evidence reference stays out of the URL. */
    re("balances/leave-preview"),
    re(`balances/worked-time/${N}/reverse`),
    re(`balances/debt/${N}/cancel`),
    re("balances/imports/(xls|profiles)"),
    re(`balances/imports/${N}/apply`),
    re(`balances/imports/${N}/cancel`),
    re(`balances/import-rows/${N}/reverse`),
    re(`balances/import-rows/${N}/match`),
    re(`balances/absence/${N}(/reverse)?`),
    re("balances/(administrative|close-year)"),
    re("balances/permission-preview"),
    re("balances/cutover/activate"),
    re(`balances/cutover/employees/${N}/review`),
    re(`balances/review-items/${N}/resolve`),
    re("balances/status-intervals"),
    re(`balances/status-intervals/${N}/change`),
    re(`balances/administrative/${N}/cancel`),
    re(`balances/emergency/${N}`),
    re("compensatory-conversions(/preview)?"),
    re(`compensatory-conversions/${N}/reverse`),
    re("leave-requests"),
    re(`leave-requests/${N}/${ACTION}`),
    re("permission-requests"),
    re(`permission-requests/${N}/${ACTION}`),
    re("leave-types"),
    re(`approval-workflows/${N}/resolve-legacy`),
    /* R3/UAT-21 administrative lifecycle: terminate a stuck workflow with a recorded reason. */
    re(`approval-workflows/${N}/terminate`),
    re("notifications/read-all"),
    re(`notifications/${N}/read`),
  ],
  PUT: [re(`approval-routes/${TYPES}`), re(`approval-workflows/executive-leave/${N}`), re(`leave-types/${N}`)],
};

/** Every field the approvals forms may send. Anything else is dropped before it reaches Laravel. */
export const AP_FIELDS = [
  "substitute_exempt_leave_type_ids",
  "bucket", "field", "delta", "month", "confirmed_unpaid", "last_day", "confirm_actual_absence",
  "request_id",
  "target", "source_reference",
  "adapter", "covered_from", "covered_to", "mode", "current_values_confirmed", "overtime_unpaid_confirmed", "rows", "row_ids", "replace_existing",
  "employee_uuid", "confirm_employee_uuid", "skip", "mapping", "semantics_confirmed",
  "amount", "year", "effective_date", "source_key", "as_of", "kind", "verified_years", "evidence", "annual_restore_days", "payroll_reverse_days", "void",
  "unit", "payroll_period", "approval_reference", "currency", "worked_minutes", "evidence_reference", "special_event_date",
  "adjustment_amount", "review_occurrence",
  "duration_minutes", "settlement_components",
  "leave_type_id", "start_date", "end_date", "project_id", "reason", "substitute_employee_id", "alternative_approvers",
  "type", "date", "start_time", "end_time", "duration_hours",
  "step_id", "comments", "rejection_reason", "exceptional", "approver_employee_id",
  "confirm", "reminders_enabled", "reminder_after_hours", "reminder_repeat_hours", "steps", "source",
  "balance_resolution", "evidence", "usage", "employee_id", "executive_leave_recording", "attachment_url", "enabled",
  "department_id", "classification", "name", "code", "description", "is_paid", "deducts_from_annual_balance", "is_active", "accounting_category",
  /* R09/D07: the administrator-only confidential note the administrative form already collects. The backend validates it
     (2-1000 chars), stores it in its own column, gates it behind balances.awards.manage and never returns it to employees. */
  "internal_note",
  /* R13/owner decision: the structured qualification-debt review outcome. The backend validates every one of these against
     the same employee, year, movement kind and the computed outstanding debt; the BFF only carries them. */
  "outcome", "correction_movement_id", "acknowledged_amount", "source_movement_id",
  /* V6 (V5-04/V5-05): the structured outcome for imported opening history carries the exact allocation and affected period. */
  "allocation_id", "verified_allocation_days", "affected_from", "affected_to",
  "cutover_date", "status", "effective_from", "effective_to",
  /* R12/D03: the sick settlement correction is previewed first; the confirm carries the fingerprint of the state it saw. */
  "preview_fingerprint",
  /* UAT-09 (R3 browser verification): the compensatory conversion preview and confirm both carry the whole number of
     days to convert. Without it the backend rejected every preview and conversion as a missing field, so the form
     could not be used at all from the browser even though the endpoints worked. */
  "days",
] as const;

const int = (x: unknown): number | null => (typeof x === "number" && Number.isInteger(x) && x > 0 ? x : null);

/** Nested bodies are rebuilt key by key; nothing else from the browser is forwarded. */
function cleanBody(raw: Record<string, unknown>): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const field of AP_FIELDS) {
    if (field in raw) clean[field] = raw[field];
  }
  if ("substitute_exempt_leave_type_ids" in clean) {
    const ids = clean.substitute_exempt_leave_type_ids;
    clean.substitute_exempt_leave_type_ids = ids === null ? null : Array.isArray(ids) && ids.length <= 100 ? ids.map(int) : [null];
  }
  if ("rows" in clean) {
    const fields=["annual_available","annual_used","annual_pending","annual_carried","casual_used","sick_allowance","sick_used","sick_settled_days","compensatory_minutes","overtime_minutes","regular_used_minutes"];
    clean.rows=Array.isArray(clean.rows)&&clean.rows.length<=500?clean.rows.map(value=>{
      const row=(value??{}) as Record<string,unknown>;const amounts:Record<string,string>={};
      if(row.amounts&&typeof row.amounts==="object")for(const field of fields){const amount=(row.amounts as Record<string,unknown>)[field];if(typeof amount==="string"&&amount.length<=32)amounts[field]=amount;}
      return {source_name:typeof row.source_name==="string"?row.source_name.slice(0,200):null,hire_date:typeof row.hire_date==="string"?row.hire_date.slice(0,10):null,amounts};
    }):null;
  }
  if("row_ids" in clean)clean.row_ids=Array.isArray(clean.row_ids)&&clean.row_ids.length<=500?clean.row_ids.map(int):null;
  if (Array.isArray(clean.settlement_components)) {
    clean.settlement_components = clean.settlement_components.slice(0,4).map(value => {
      const row = (value ?? {}) as Record<string,unknown>;
      return {source: typeof row.source === "string" ? row.source.slice(0,20) : null, minutes:int(row.minutes)};
    });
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
  const keys = AP_READS[path] ?? (/^(?:(?:(leave|permission)-requests|balances\/imports)\/[1-9]\d{0,9}|approval-workflows\/[1-9]\d{0,9}\/diagnostic)$/.test(path) ? [] : undefined);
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

/** Staging refusals that the importer can explain in the user's own language, keyed by the backend's exact message. */
const IMPORT_REFUSALS: Record<string, string> = {
  "The as-of date, covered-from and covered-to dates must all fall inside the import year.": "importYearMismatch",
  "Each source employee name needs at least two characters.": "importNameTooShort",
  "Usage amounts cannot be negative. Only available and carried balances may be negative.": "importNegativeAmount",
  "This employee already has an applied row in this batch. Correct the existing row instead of adding a second one.": "importDuplicateEmployee",
};

export async function apWrite(req: NextRequest, method: "POST" | "PUT", segs: string[]): Promise<NextResponse> {
  if (!isSameOriginRequest(req)) return json({ message: "untrusted_origin" }, 403);
  const path = segs.join("/");
  if (!AP_WRITES[method].some((r) => r.test(path))) return json({ message: "not_found" }, 404);
  const token = readSessionCookie(req);
  if (!token) return json({ message: "unauthenticated" }, 401);

  if (path === "balances/imports/xls") {
    if (Number(req.headers.get("content-length") ?? 0) > 6 * 1024 * 1024) return json({ message: "invalid_request" }, 413);
    try {
      const reader=req.body?.getReader();if(!reader)return json({message:"invalid_request"},400);
      const chunks:Uint8Array[]=[];let length=0;
      for(;;){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>6*1024*1024){await reader.cancel();return json({message:"invalid_request"},413);}chunks.push(value);}
      const bytes=new Uint8Array(length);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
      const raw = await new Response(bytes,{headers:{"content-type":req.headers.get("content-type")??""}}).formData(), body = new FormData();
      const file = raw.get("file");
      if (!(file instanceof File) || file.size > 5 * 1024 * 1024) return json({ message: "invalid_request" }, 422);
      body.set("file",file);
      for (const field of ["action","header_row","profile_id","settings"]) {
        const value=raw.get(field);if (typeof value === "string" && value.length <= (field === "settings" ? 500000 : 50)) body.set(field,value);
      }
      const result=await uploadBalanceWorkbook(token,body);
      if (result.ok) return json(result.data,200);
      /* UAT-01a: a staging refusal used to reach the browser as the bare word "validation", so every failure looked
         arbitrary. Known refusals keep their own stable code; anything else stays a generic validation failure. */
      const detail = (result.data as { message?: unknown } | null)?.message;
      const code = typeof detail === "string" ? IMPORT_REFUSALS[detail] : undefined;
      return json(code ? { message: "validation", code } : { message: result.status===403?"forbidden":"validation" }, result.status===403?403:result.status===null?503:422);
    } catch { return json({message:"invalid_request"},400); }
  }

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
  if (r.status === 409 && /^balances\/review-items\/\d+\/resolve$/.test(path) && body.outcome === "adjusted") {
    const reason = (r.data as { message?: unknown } | null)?.message;
    const adjustmentRefusals: Record<string, string> = {
      "An accounting policy is required for this review adjustment.": "adjustmentPolicyMissing",
      "A destination-year policy is required.": "adjustmentPolicyMissing",
      "Resolve pending source-year reservations before carryover; do not lose or double carry them.": "adjustmentPending",
      "Carryover waits for the evidenced correction of this year's imported sick settlement.": "adjustmentSickReview",
      "Expiring carryover needs an explicitly reviewed consumption rule.": "adjustmentExpiry",
      "Sick liability settles only after the calendar year closes.": "sickYearOpen",
    };
    if (typeof reason === "string" && Object.hasOwn(adjustmentRefusals, reason)) {
      return json({ message: "conflict", code: adjustmentRefusals[reason] }, 409);
    }
  }
  if (r.status === 422) {
    const sanitized = sanitize422(r.data, [...AP_FIELDS, "route"]);
    return sanitized ? json(sanitized, 422) : json({ message: "validation", errors: {} }, 422);
  }
  if (!r.ok) {
    if (r.status === 401) return json({ message: "session_expired" }, 401);
    if (r.status === 403) return json({ message: "forbidden" }, 403);
    if (r.status === 404) return json({ message: "not_found" }, 404);
    if (r.status === 409) {
      const code = (r.data as { code?: unknown } | null)?.code;
      return json(typeof code === "string" && code.length <= 40 ? { message: "conflict", code } : { message: "conflict" }, 409);
    }
    if (r.status === 429) return json({ message: "rate_limited" }, 429);
    return json({ message: "unavailable" }, 503);
  }
  const data = (r.data as { data?: unknown } | null | undefined)?.data ?? null;
  return json({ ok: true, data }, 200);
}
