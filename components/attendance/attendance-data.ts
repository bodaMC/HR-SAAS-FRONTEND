import { useEffect, useState } from "react";

export type Person = { id: number; name: string; code: string | null; department: string | null };
export type Page<T> = { data: T[]; current_page: number; last_page: number; total: number };
export type DayStatus = "complete" | "missing" | "gap" | "review";
export type Day = Person & { clock_in: string | null; clock_out: string | null; status: DayStatus; manual_in: boolean; manual_out: boolean };
export type Batch = { id: number; attendance_date: string; effective_date: string; active: boolean; revision: number; format: string; row_count: number; mapped_count: number; unresolved_count: number; remaining_unresolved_count: number; coverage_gap: number; created_at: string; actor: string };
export type Evidence = { id: number; row: number; revision: number; name: string; department: string | null; raw_in: string; raw_out: string; clock_in: string | null; clock_out: string | null; outcome: string; disposition: string; employee_id: number | null; mapping_version: number | null; prior_row_id: number | null };
export type Detail = { date: string; state?: number[]; proposals?: Proposal[]; corrections?: CorrectionHistory[]; rows: Page<Evidence>; summary?: Batch; employee?: Person; groups?: { name: string; row: number }[]; effective?: { clock_in: string | null; clock_out: string | null; clock_in_row_id: number | null; clock_out_row_id: number | null } };
export type Daily = { date: string; today: string; timezone: string; last: Pick<Batch, "created_at" | "coverage_gap" | "unresolved_count"> | null; rows: Page<Day>; state: number[]; counts: Partial<Record<DayStatus, number>>; departments: { id: number; name: string }[] };
export type Mapping = { name: string; department: string | null; version: number; first_name: string; last_name: string; employee_number: string | null; import_id: number | null; source_row: number | null };
export type PreviewRow = { row: number; name: string; department: string | null; clock_in: string | null; clock_out: string | null; raw_in: string; raw_out: string; issue: string | null; mapped: Person | null; suggestion: Person | null; candidates: Person[]; prior_in: string | null; prior_out: string | null; change: string };
export type Preview = { id: string; date: string; token: string; revision: number; format: string; rows: PreviewRow[]; groups: { name: string; row: number }[]; blank: number; coverage_gap: number; expected: number; same_file: boolean };
export type Decision = { row: number; employee_id?: number; replace?: boolean; skip?: boolean; manual?: boolean };
export type PlannedRow = { row: number; name: string; outcome: string; employee: Person | null; prior_in: string | null; prior_out: string | null; incoming_in: string | null; incoming_out: string | null; effective_in: string | null; effective_out: string | null };
export type Plan = { token: string; mapped: number; unresolved: number; gap: number; rows: PlannedRow[] };

export type Punch = "clock_in" | "clock_out";
type Pair = Record<Punch, string | null>;
export type Proposal = Pair & { id: number; revision: number; equivalent: number; outcome: string };
export type Impact = { employee: number; name: string | null; date: string; before: Pair; projection: Pair };
export type CorrectionHistory = { id: number; action: string; reason: string; actor: string; created_at: string; impact?: Impact };
type ReportChoice = { report: number; resolution?: "keep" | "incoming" };
export type Correction =
  | { action: "edit"; employee: number; date: string; field: Punch; current: string | null; value: string | null; pending?: "keep" | "reject" }
  | { action: "restore"; employee: number; date: string; field: Punch; previous: number; pending?: "keep" | "reject" }
  | { action: "approve" | "reject"; employee: number; date: string; proposal: number }
  | (ReportChoice & { action: "reverse" })
  | (ReportChoice & { action: "withdraw"; source_row: number })
  | (ReportChoice & { action: "move"; new_date: string; date_confirmed: boolean })
  | (ReportChoice & { action: "replace"; replacement: number })
  | (ReportChoice & Pair & { action: "repair"; source_row: number; target: number })
  | (ReportChoice & { action: "prospective" | "historical" | "recover"; source_row: number; target: number });
export type CorrectionPlan = { token: string; state: number[]; ready: boolean; impact: Impact[]; proposals: Proposal[]; mapping?: { name: string; target_name: string; prior_name: string | null; version: number; before: { version: number } | null }; conflicts: { employee: number; date: string; row: number; duplicate: boolean }[] };

export function requestKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

export class AttendanceError extends Error {
  constructor(code: string, readonly row?: number) { super(code); }
}

export async function request<T>(path: string, body?: FormData | object, signal?: AbortSignal): Promise<T> {
  const multipart = body instanceof FormData;
  const response = await fetch("/api/attendance/" + path, {
    method: body ? "POST" : "GET", cache: "no-store",
    headers: body && !multipart ? { "Content-Type": "application/json" } : undefined,
    body: !body ? undefined : multipart ? body : JSON.stringify(body),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
  });
  const data = await response.json();
  if (!response.ok || data.data == null) throw new AttendanceError(data.code ?? "unavailable", data.row);
  return data.data;
}

export function errorCode(error: unknown) {
  return error instanceof AttendanceError ? error.message : "unavailable";
}

export function useAttendance<T>(path: string | null, version = 0) {
  const [state, setState] = useState<{ path: string; version: number; value?: T; error?: string } | null>(null);
  useEffect(() => {
    if (!path) return;
    const control = new AbortController();
    request<T>(path, undefined, control.signal).then(
      (value) => { if (!control.signal.aborted) setState({ path, version, value }); },
      (error) => { if (!control.signal.aborted) setState({ path, version, error: errorCode(error) }); },
    );
    return () => control.abort();
  }, [path, version]);
  return state?.path === path && state.version === version ? state : null;
}

export function timePair(incoming: string | null, outgoing: string | null) {
  return (incoming || "—") + " / " + (outgoing || "—");
}
