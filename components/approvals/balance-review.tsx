"use client";
/**
 * D16/F13-F18 review items queue and employment-status intervals (record with a preview first).
 * Resolution and interval changes are reasoned postings through the backend; this panel is presentation only.
 */
import { useRef, useState } from "react";
import { useI18n } from "@/lib/i18n/client";
import { apCall } from "@/lib/approvals/client";
import { Button } from "@/components/ui/button";
import { SelectField, TextAreaField, TextField } from "@/components/ui/form-controls";
import { ErrBox, OkBox, useLoad } from "./shared";

type ReviewItem = { id: number; employee_id: number; balance_policy_id: number | null; kind: string; year: number | null; status: string; detail: Record<string, unknown> | null; occurrences: number; last_seen_at: string | null };

export function BalanceReviewItems({ manage, onSaved }: { manage: boolean; onSaved: () => void }) {
  const { t } = useI18n(); const l = (key: string) => t(`balancePolicies.review.${key}`);
  const [status, setStatus] = useState("open");
  const [tick, setTick] = useState(0);
  const { data, failed } = useLoad<{ data: ReviewItem[] }>(`balances/review-items?status=${status}`, tick);
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), [ok, setOk] = useState(false);
  const lock = useRef(false);
  async function resolve(id: number, body: Record<string, unknown>) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(null); setOk(false);
    const result = await apCall("POST", `balances/review-items/${id}/resolve`, body);
    lock.current = false; setBusy(false);
    if (!result.ok) {
      const refusal = ["adjustmentPolicyMissing", "adjustmentPending", "adjustmentSickReview", "adjustmentExpiry"];
      if (result.code && refusal.includes(result.code)) setError(`balancePolicies.v7.${result.code}`);
      else if (result.code === "sickYearOpen") setError("balancePolicies.account.sickYearOpen");
      else if (body.outcome === "adjusted" || body.outcome === "verified_unaffected") {
        setError(result.status === 409 ? "balancePolicies.v7.reviewConflict" : result.status === 422 ? "balancePolicies.v7.reviewValidation" : "balancePolicies.failed");
        if (result.status === 409 && !result.code) setTick(v => v + 1);
      } else setError("balancePolicies.failed");
      return;
    }
    setOk(true); setTick((v) => v + 1); onSaved();
  }
  if (failed) return null;
  const kindLabel = (kind: string) => {
    if (kind === "policy_end_opening_history_review") return t("balancePolicies.v7.policyEndReview");
    if (kind === "status_interval_opening_history_review") return t("balancePolicies.v7.statusReview");
    const key = `balancePolicies.review.kind.${kind}`;
    const value = t(key);
    return value === key ? kind : value;
  };
  const rows = data?.data ?? [];
  return <section className="grid gap-3 rounded-xl border border-border bg-surface p-4" data-testid="balance-review-items">
    <div className="flex flex-wrap items-end justify-between gap-2"><h2>{l("title")}</h2><SelectField id="review-status" label={l("status")} value={status} onChange={(v) => { setStatus(v); }} options={[{ value: "open", label: l("statusOpen") }, { value: "resolved", label: l("statusResolved") }]} /></div>
    <ErrBox k={error} /><OkBox k={ok ? "balancePolicies.review.saved" : null} />
    {data === null ? <p className="text-sm text-foreground-muted">{t("balancePolicies.cutover.loading")}</p> : !rows.length ? <p className="rounded-lg border border-border bg-surface-muted px-3 py-2 text-sm text-foreground-muted" data-testid="review-empty">{l("empty")}</p> : (
      <ul className="grid gap-2">{rows.map((row) => (
        <li key={`${row.id}:${row.occurrences}`} className="grid gap-2 rounded-lg border border-border p-3 text-sm" data-testid="review-item">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{kindLabel(row.kind)}</span>
            {row.year ? <span className="text-xs text-foreground-muted" dir="ltr">{row.year}</span> : null}
            <span className="rounded-full border border-border px-2 py-0.5 text-[11px] text-foreground-muted">{l("occurrences")}: {row.occurrences}</span>
          </div>
          {row.detail ? <p className="text-xs text-foreground-muted" dir="ltr">{JSON.stringify(row.detail)}</p> : null}
          {row.last_seen_at ? <p className="text-xs text-foreground-muted">{l("lastSeen")}: <span dir="ltr">{row.last_seen_at.slice(0, 10)}</span></p> : null}
          {manage && status === "open" ? <ReviewResolve row={row} busy={busy} onResolve={(body) => void resolve(row.id, body)} /> : null}
        </li>))}</ul>)}
  </section>;
}

/** R13 (owner decision): the qualification-debt review closes only through a structured outcome, never a free-text note alone. */
function ReviewResolve({ row, busy, onResolve }: { row: ReviewItem; busy: boolean; onResolve: (body: Record<string, unknown>) => void }) {
  const { t } = useI18n(); const l = (key: string) => t(`balancePolicies.review.${key}`);
  const [evidence, setEvidence] = useState(""), [outcome, setOutcome] = useState(""), [correction, setCorrection] = useState(""), [amount, setAmount] = useState("");
  const guarded = row.kind === "qualification_correction_debt_review";
  /* V6 (V5-04/V5-05): imported opening history whose effect cannot be established. Structured outcomes only. */
  const imported = row.kind === "policy_end_opening_history_review" || row.kind === "status_interval_opening_history_review";
  const [adjustment, setAdjustment] = useState(""), [allocDays, setAllocDays] = useState("");
  const period = row.detail as { affected_from?: string; affected_to?: string; allocation_id?: number } | null;
  const sourceId = Number((row.detail as { qualification_movement_id?: number } | null)?.qualification_movement_id) || undefined;
  const decimal = /^-?\d{1,8}(\.\d{1,12})?$/;
  const bound = !!period?.allocation_id && !!period.affected_from && !!period.affected_to;
  const evidenceLength = [...evidence.trim()].length;
  const importedReady = bound && (outcome === "adjusted"
    ? decimal.test(adjustment.trim()) && /[1-9]/.test(adjustment) && evidenceLength >= 5 && evidenceLength <= 1000
    : outcome === "verified_unaffected" && decimal.test(allocDays.trim()) && evidenceLength >= 10 && evidenceLength <= 2000);
  const ready = imported ? importedReady : !guarded || (outcome === "corrected" ? /^\d+$/.test(correction) : outcome === "verified_valid" ? amount.trim() !== "" && sourceId !== undefined && evidence.trim().length >= 10 : false);
  function submit() {
    const body: Record<string, unknown> = { evidence: evidence || undefined };
    if (guarded && outcome === "corrected") Object.assign(body, { outcome, correction_movement_id: Number(correction) });
    if (guarded && outcome === "verified_valid") Object.assign(body, { outcome, acknowledged_amount: amount.trim(), source_movement_id: sourceId });
    if (imported && ready) Object.assign(body, {
      outcome, allocation_id: period?.allocation_id, affected_from: period?.affected_from, affected_to: period?.affected_to,
      review_occurrence: row.occurrences,
      ...(outcome === "adjusted" ? { adjustment_amount: adjustment.trim() } : { verified_allocation_days: allocDays.trim() }),
    });
    onResolve(body);
  }
  return <>
    {guarded ? <div className="grid gap-2" data-testid={`review-outcome-${row.id}`}>
      <SelectField id={`review-outcome-select-${row.id}`} label={l("outcome")} value={outcome} onChange={setOutcome} options={[{ value: "", label: l("outcomeChoose") }, { value: "corrected", label: l("outcomeCorrected") }, { value: "verified_valid", label: l("outcomeValid") }]} />
      {outcome === "corrected" ? <TextField id={`review-correction-${row.id}`} label={l("correctionRef")} value={correction} onChange={setCorrection} /> : null}
      {outcome === "verified_valid" ? <><p className="text-xs text-foreground-muted">{l("validNote")}</p><TextField id={`review-amount-${row.id}`} label={l("ackAmount")} value={amount} onChange={setAmount} /></> : null}
    </div> : null}
    {imported ? <div className="grid gap-2" data-testid={`review-imported-${row.id}`}>
      <SelectField id={`review-outcome-select-${row.id}`} label={l("outcome")} value={outcome} onChange={setOutcome} options={[{ value: "", label: l("outcomeChoose") }, { value: "adjusted", label: l("outcomeAdjusted") }, { value: "verified_unaffected", label: l("outcomeUnaffected") }]} />
      <p className="text-xs text-foreground-muted">{l("allocationRef")}: <bdi>{period?.allocation_id ?? "—"}</bdi> · {l("affectedFrom")}: <bdi>{period?.affected_from}</bdi> · {l("affectedTo")}: <bdi>{period?.affected_to}</bdi></p>
      {!bound ? <p role="status">{t("balancePolicies.v7.reviewAllocationMissing")}</p> : null}
      {outcome === "adjusted" ? <TextField id={`review-adjustment-${row.id}`} label={t("balancePolicies.v7.adjustmentDays")} value={adjustment} onChange={setAdjustment} /> : null}
      {outcome === "verified_unaffected" ? <TextField id={`review-alloc-days-${row.id}`} label={l("allocationDays")} value={allocDays} onChange={setAllocDays} /> : null}
    </div> : null}
    <TextAreaField id={`review-evidence-${row.id}`} label={imported && outcome === "adjusted" ? l("reason") : guarded || imported ? l("evidenceRequired") : l("evidence")} value={evidence} onChange={setEvidence} />
    <div><Button type="button" variant="ghost" disabled={busy || !ready} onClick={submit}>{imported && outcome === "adjusted" ? t("balancePolicies.v7.adjustAndResolve") : l("resolve")}</Button></div>
  </>;
}

export function StatusIntervals({ manage, employee, onSaved }: { manage: boolean; employee: string; onSaved: () => void }) {
  const { t } = useI18n(); const l = (key: string) => t(`balancePolicies.review.${key}`);
  const [status, setStatus] = useState("on_leave"), [from, setFrom] = useState(""), [to, setTo] = useState(""), [reason, setReason] = useState("");
  const [preview, setPreview] = useState<IntervalPreview | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(false), [ok, setOk] = useState(false);
  const lock = useRef(false);
  async function run(confirm: boolean) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(false); setOk(false);
    const result = await apCall("POST", "balances/status-intervals", { employee_id: Number(employee), status, effective_from: from, effective_to: to || undefined, reason, confirm });
    lock.current = false; setBusy(false);
    if (!result.ok) { setError(true); return; }
    if (confirm) { setOk(true); setPreview(null); setReason(""); onSaved(); } else setPreview(normalizeIntervalPreview((result.data as { data: RawIntervalPreview }).data));
  }
  if (!manage) return null;
  const valid = employee !== "" && from !== "" && reason.trim().length >= 5;
  return <section className="grid gap-3 rounded-xl border border-border bg-surface p-4" data-testid="balance-status-intervals">
    <h2>{l("intervalsTitle")}</h2>
    <p className="text-xs text-foreground-muted">{l("intervalsNote")}</p>
    <ErrBox k={error ? "balancePolicies.failed" : null} /><OkBox k={ok ? "balancePolicies.review.saved" : null} />
    <div className="grid gap-3 sm:grid-cols-2"><SelectField id="interval-status" label={l("status")} value={status} onChange={(v) => { setStatus(v); setPreview(null); }} options={[{ value: "on_leave", label: l("onLeave") }, { value: "suspended", label: l("suspended") }]} /><div className="grid grid-cols-2 gap-2"><TextField id="interval-from" type="date" label={l("from")} value={from} onChange={(v) => { setFrom(v); setPreview(null); }} /><TextField id="interval-to" type="date" label={l("to")} value={to} onChange={(v) => { setTo(v); setPreview(null); }} /></div></div>
    <TextAreaField id="interval-reason" label={l("reason")} value={reason} onChange={(v) => { setReason(v); setPreview(null); }} required />
    <div className="flex gap-2">{!preview ? <Button type="button" disabled={busy || !valid} onClick={() => void run(false)}>{l("preview")}</Button> : <Button type="button" disabled={busy} onClick={() => void run(true)}>{l("confirm")}</Button>}</div>
    {preview ? <div className="grid gap-1 rounded-lg border border-border p-3 text-sm" data-testid="interval-preview"><p className="text-xs text-foreground-muted">{l("previewNote")}</p>{(preview.rows ?? []).length ? (preview.rows ?? []).map((row, i) => <p key={i}>{l("policyDifference")}: <span dir="ltr">{row.from} → {row.to}</span>: {row.amount} {l("days")}</p>) : <p>{l("noEffect")}</p>}{(preview.review ?? []).length ? <p role="status" data-testid="interval-review-required">{l("reviewRequired")}</p> : null}{(preview.blocked ?? []).length ? <div role="alert" className="text-danger">{(preview.blocked ?? []).map((code) => <p key={code}>{code}</p>)}</div> : null}</div> : null}
  </section>;
}

type StatusIntervalRow = { id: number; status: string; effective_from: string; effective_to: string | null; voided_at: string | null; reason: string | null; can_change: boolean };
type IntervalPreview = { rows?: { from: string; to: string; amount: string }[]; blocked?: string[]; review?: { year: number }[] };
/* The backend states the reconciliation under `reconciliation` and, since V6, the unquantifiable imported history under `requires_review`. */
type RawIntervalPreview = { rows?: IntervalPreview["rows"]; reconciliation?: IntervalPreview["rows"]; blocked?: string[]; requires_review?: { year: number }[] };
const normalizeIntervalPreview = (d: RawIntervalPreview): IntervalPreview => ({ rows: d.rows ?? d.reconciliation, blocked: d.blocked, review: d.requires_review });
export function StatusIntervalList({ intervals, onSaved }: { intervals: StatusIntervalRow[]; onSaved: () => void }) {
  const { t } = useI18n(); const l = (key: string) => t(`balancePolicies.review.${key}`);
  const [end, setEnd] = useState<Record<number, string>>({});
  const [reason, setReason] = useState<Record<number, string>>({});
  const [preview, setPreview] = useState<{ id: number; mode: "end" | "void" } & IntervalPreview | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(false), [ok, setOk] = useState(false);
  const lock = useRef(false);
  async function run(id: number, mode: "end" | "void", confirm: boolean) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(false); setOk(false);
    const result = await apCall("POST", `balances/status-intervals/${id}/change`, mode === "void" ? { void: true, reason: reason[id] ?? "", confirm } : { effective_to: end[id] ?? "", reason: reason[id] ?? "", confirm });
    lock.current = false; setBusy(false);
    if (!result.ok) { setError(true); return; }
    if (confirm) { setOk(true); setPreview(null); onSaved(); } else setPreview({ id, mode, ...normalizeIntervalPreview((result.data as { data: RawIntervalPreview }).data) });
  }
  if (!intervals.length) return <p className="text-sm text-foreground-muted" data-testid="interval-list-empty">{l("intervalsEmpty")}</p>;
  return <section className="grid gap-3" data-testid="balance-interval-list">
    <h2>{l("intervalsList")}</h2>
    <ErrBox k={error ? "balancePolicies.failed" : null} /><OkBox k={ok ? "balancePolicies.review.saved" : null} />
    <ul className="grid gap-2">{intervals.map((row) => (
      <li key={row.id} className="grid gap-2 rounded-lg border border-border p-3 text-sm" data-testid={`interval-row-${row.id}`}>
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{l(row.status === "on_leave" ? "onLeave" : "suspended")}</span>
          <span dir="ltr" className="text-xs text-foreground-muted">{row.effective_from} → {row.effective_to ?? l("openInterval")}</span>
          {row.voided_at ? <span className="rounded-full border border-border px-2 py-0.5 text-[11px] text-foreground-muted">{l("voided")}</span> : null}
        </div>
        {row.reason ? <p className="text-xs text-foreground-muted">{row.reason}</p> : null}
        {row.can_change && !row.voided_at ? <div className="grid gap-2">
          <div className="grid gap-3 sm:grid-cols-2"><TextField id={`interval-end-${row.id}`} type="date" label={l("endDate")} value={end[row.id] ?? ""} onChange={(v) => { setEnd((old) => ({ ...old, [row.id]: v })); setPreview(null); }} /><TextAreaField id={`interval-change-reason-${row.id}`} label={l("reason")} value={reason[row.id] ?? ""} onChange={(v) => { setReason((old) => ({ ...old, [row.id]: v })); setPreview(null); }} required /></div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="ghost" disabled={busy || !(end[row.id]) || (reason[row.id] ?? "").trim().length < 5} onClick={() => void run(row.id, "end", preview?.id === row.id && preview.mode === "end")}>{preview?.id === row.id && preview.mode === "end" ? l("confirm") : l("endInterval")}</Button>
            <Button type="button" variant="ghost" disabled={busy || (reason[row.id] ?? "").trim().length < 5} onClick={() => void run(row.id, "void", preview?.id === row.id && preview.mode === "void")}>{preview?.id === row.id && preview.mode === "void" ? l("confirm") : l("voidInterval")}</Button>
          </div>
          {preview?.id === row.id ? <div className="grid gap-1 rounded-lg border border-border p-3 text-sm" data-testid={`interval-change-preview-${row.id}`}><p className="text-xs text-foreground-muted">{l("previewNote")}</p>{(preview.rows ?? []).length ? (preview.rows ?? []).map((r, i) => <p key={i}>{l("policyDifference")}: <span dir="ltr">{r.from} → {r.to}</span>: {r.amount} {l("days")}</p>) : <p>{l("noEffect")}</p>}{(preview.review ?? []).length ? <p role="status" data-testid="interval-review-required">{l("reviewRequired")}</p> : null}{(preview.blocked ?? []).length ? <div role="alert" className="text-danger">{(preview.blocked ?? []).map((code) => <p key={code}>{code}</p>)}</div> : null}</div> : null}
        </div> : null}
      </li>))}</ul>
  </section>;
}
