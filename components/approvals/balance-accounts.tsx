"use client";

import { useRef, useState } from "react";
import { useI18n } from "@/lib/i18n/client";
import { apCall } from "@/lib/approvals/client";
import { Button } from "@/components/ui/button";
import { SelectField, TextAreaField, TextField } from "@/components/ui/form-controls";
import { ErrBox, OkBox, useLoad } from "./shared";
import { BalanceReviewItems, StatusIntervals, StatusIntervalList } from "./balance-review";
import { PolicyExceptions } from "./policy-exceptions";
import type { PolicyException } from "@/lib/approvals/types";
import { BalanceAdministrative } from "./balance-administrative";
import { BalanceTools,BalanceCorrectionEffects,type CorrectionEffects } from "./balance-tools";
import { BalanceImport } from "./balance-import";
import { BalanceCutover } from "./balance-cutover";
import { BalanceExceptions } from "./balance-exceptions";

type Movement = { id: number; kind: string; bucket:string;amount: string; date: string; from: string | null; to: string | null; reason: string | null; unit: string; can_cancel?: boolean;counter_unit?:string|null;internal_note?:string|null;explanation?:{field?:string;counter_before?:string;counter_after?:string} };
type Account = { year: number; allocations: { id: number; category: string; allocated: string; carried: string; used: string; pending: string; remaining: string }[]; movements: Movement[]; casual: { used_quota_days: string; max_quota_days: string; pending_quota_days: string } | null; sick: { used_sick_days: string; policy_threshold_days: string } | null; next_grants: { from: string; until: string; amount: string|null;requires_review?:boolean }[]; exceptions: { id: number; start_date: string; policy_exceptions: PolicyException[] }[] };
type RegularPeriod={month:number;normal_allocated_hours:string;normal_used_hours:string;normal_pending_hours:string;shared_period:{from:string;to:string}|null};
type StatusIntervalRow={id:number;status:string;effective_from:string;effective_to:string|null;voided_at:string|null;reason:string|null;can_change:boolean};
type AccountDetails={final_dues_review_required:boolean;qualification?:{kind:string|null;effective_date:string;verified_years:string|null;evidence:string|null}|null;status_intervals?:StatusIntervalRow[];sick_unsettled_days:string|null;sick_allowance_preview:string|null;sick_settled_days:string;sick: {total_penalty_deduction_days:string}|null;compensatory:{available_hours:string;total_earned_hours:string;used_as_permission_hours:string;converted_to_leave_hours:string;pending_permission_hours:string}|null;overtime:{earned_minutes:number;used_minutes:number;pending_minutes:number}|null;regular_current:{from:string;to:string;allocated_minutes:string;used_minutes:string;pending_minutes:string;available_minutes:string}|null;regular_periods?:RegularPeriod[]};

type BeforeAfter<T> = { before: T; after: T };
type SickCorrectionYear = {
  year: number;
  annual: BeforeAfter<{ remaining_days: string; carried_over_days: string } | null>;
  payroll: BeforeAfter<string> & { period: string; posted_days: string };
  settlement: BeforeAfter<{ liability: string } | null>;
};
type SickCorrectionPreview = {
  settled_days?: string; excess_days?: string; annual_restore_days?: string; payroll_reverse_days?: string;
  preview_fingerprint?: string; reason?: string; can_apply?: boolean; blocks?: string[]; affected_years?: SickCorrectionYear[];
};

function exactDays(value?: string | null) {
  return value?.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "") ?? "—";
}

export function BalanceAccounts({ manage, awards, viewOthers, imports, correct }: { manage: boolean; awards: boolean; viewOthers: boolean; imports: boolean; correct: boolean }) {
  const { t, locale } = useI18n();
  const [employee, setEmployee] = useState(""), [year, setYear] = useState("");
  const [search,setSearch]=useState("");
  const [tick, setTick] = useState(0), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), [ok, setOk] = useState(false);
  const [date, setDate] = useState(""), [amount, setAmount] = useState(""), [reason, setReason] = useState(""), [kind, setKind] = useState("insurance"), [years, setYears] = useState(""), [evidence, setEvidence] = useState("");
  const [preview, setPreview] = useState<{ before: string; after: string;effects?:CorrectionEffects } | null>(null), [key, setKey] = useState("");
  const [admin, setAdmin] = useState("adjustment");
  const [cancelTarget, setCancelTarget] = useState<number | null>(null);
  const [qcDate, setQcDate] = useState(""), [qcKind, setQcKind] = useState("insurance"), [qcYears, setQcYears] = useState(""), [qcEvidence, setQcEvidence] = useState(""), [qcReason, setQcReason] = useState("");
  const [qcPreview, setQcPreview] = useState<{ rows?: { from: string; to: string; amount: string }[]; blocked?: string[]; debts?: number } | null>(null), [qcKey, setQcKey] = useState("");
  const [ssYear, setSsYear] = useState(""), [ssAnnual, setSsAnnual] = useState(""), [ssPayroll, setSsPayroll] = useState(""), [ssEvidence, setSsEvidence] = useState("");
  const [ssPreview, setSsPreview] = useState<SickCorrectionPreview | null>(null);
  const submitting = useRef(false);
  const query = new URLSearchParams({ ...(employee ? { employee_id: employee } : {}), ...(year ? { year } : {}) });
  const { data: response, failed } = useLoad<(Account & AccountDetails) | { no_employee: true }>(`balances?${query}`, tick);
  const noEmployee = response !== null && "no_employee" in response;
  const data = response && !("no_employee" in response) ? response : null;
  const { data: employees } = useLoad<{ data: { id: number; first_name: string; last_name: string }[] }>(viewOthers ? `balances/employees?q=${encodeURIComponent(search)}` : null, 0);
  const label = (value: string) => t(`balancePolicies.account.${value}`);
  const movementLabel=(value:string)=>{const key=`balancePolicies.movements.${value}`;const result=t(key);return result===key?label("kind"):result;};
  const bucketLabel=(value:string)=>t(["annual","casual","sick","regular","compensatory","overtime"].includes(value)?`balancePolicies.tools.${value}`:value==="reward"?"balancePolicies.operations.reward":value==="deduction"?"balancePolicies.operations.deduction":value==="special"?"balancePolicies.special":"balancePolicies.account.kind");
  const n = (value: string | null | undefined) => value == null ? "—" : new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value));
  const annual = data?.allocations.find(row => row.category === "ANNUAL");
  function invalidate() { setPreview(null); setKey(""); setOk(false); }
  async function run(path: string, body: object) {
    if (submitting.current) return null;
    submitting.current=true;
    setBusy(true); setError(null); setOk(false);
    const result = await apCall("POST", path, { ...body, ...(employee ? { employee_id: Number(employee) } : {}) });
    setBusy(false);submitting.current=false;
    if (!result.ok) {
      if (path === "balances/sick-settlement-corrections" && result.status === 409 && "confirm" in body && body.confirm) {
        setSsPreview(null); setError("balancePolicies.account.sickStale");
      } else setError("balancePolicies.failed");
      return null;
    }
    setOk(true); setTick(v => v + 1); return result.data as { data: unknown };
  }
  /* R12/D03: the sick settlement correction states its consequences first; only the confirm posts, against that preview. */
  async function sickCorrection(confirm: boolean) {
    const result = await run("balances/sick-settlement-corrections", { year: Number(ssYear), annual_restore_days: ssAnnual, payroll_reverse_days: ssPayroll, evidence: ssEvidence, ...(confirm ? { confirm: true, preview_fingerprint: ssPreview?.preview_fingerprint ?? null } : {}) });
    if (!result) return;
    if (confirm) { setSsPreview(null); invalidate(); setOk(true); } else { setSsPreview(result.data as SickCorrectionPreview); setOk(false); }
  }
  async function adjust(confirm: boolean) {
    const sourceKey = key || crypto.randomUUID(); setKey(sourceKey);
    const result = await run("balances/adjustments", { amount, year: Number(year || data?.year), effective_date: date, reason, source_key: sourceKey, confirm });
    if (result && !confirm) setPreview(result.data as { before: string; after: string });
    if (result && confirm) { invalidate(); setOk(true); }
  }
  async function correctQualification(confirm: boolean) {
    const sourceKey = qcKey || crypto.randomUUID(); setQcKey(sourceKey);
    const result = await run("balances/qualification-corrections", { effective_date: qcDate, kind: qcKind, verified_years: qcYears || null, evidence: qcEvidence, reason: qcReason, source_key: sourceKey, confirm });
    if (result && !confirm) setQcPreview(result.data as { rows?: { from: string; to: string; amount: string }[]; blocked?: string[]; debts?: number });
    if (result && confirm) { setQcPreview(null); setQcDate(""); setQcEvidence(""); setQcReason(""); setQcYears(""); setQcKey(""); setOk(true); }
  }
  const regularGroups = (() => { const rows = data?.regular_periods ?? []; const groups: { key: string; label: string; shared: boolean; allocated: string; used: string; pending: string }[] = []; const byShared = new Map<string, RegularPeriod[]>(); for (const row of rows) { if (row.shared_period) { const key = `${row.shared_period.from} → ${row.shared_period.to}`; byShared.set(key, [...(byShared.get(key) ?? []), row]); } else groups.push({ key: `m${row.month}`, label: `${label("month")} ${row.month}`, shared: false, allocated: row.normal_allocated_hours, used: row.normal_used_hours, pending: row.normal_pending_hours }); } for (const [key, members] of byShared) { const sum = (f: (r: RegularPeriod) => string) => members.reduce((acc, r) => acc + Number(f(r)), 0).toFixed(2); groups.push({ key, label: key, shared: true, allocated: members[0].normal_allocated_hours, used: sum((r) => r.normal_used_hours), pending: sum((r) => r.normal_pending_hours) }); } return groups; })();
  return <div className="grid gap-4" data-testid="balance-accounts">
    <ErrBox k={error ?? failed} />{data?.final_dues_review_required ? <ErrBox k="balancePolicies.tools.finalReview"/> : null}<OkBox k={ok ? "balancePolicies.account.saved" : null} />
    <div className="grid gap-3 sm:grid-cols-2">
      {viewOthers?<TextField id="ba-search" label={t("balancePolicies.tools.search")} value={search} onChange={setSearch}/>:null}
      {viewOthers ? <SelectField id="ba-employee" label={label("employee")} value={employee} onChange={value => { setEmployee(value); setSsPreview(null); invalidate(); }} options={[{ value: "", label: label("mine") }, ...(employees?.data ?? []).map(e => ({ value: String(e.id), label: `${e.first_name} ${e.last_name}` }))]} /> : null}
      {!noEmployee ? <TextField id="ba-year" type="number" label={label("year")} value={year} placeholder={String(data?.year ?? "")} onChange={value => { setYear(value); invalidate(); }} /> : null}
    </div>
    {noEmployee ? <p role="status" data-testid="balances-no-employee">{t(viewOthers ? "balancePolicies.v7.selectEmployeeBalance" : "balancePolicies.v7.noEmployeeBalance")}</p> : null}
    {data ? <><div className="grid gap-3 sm:grid-cols-3">
      <div className="rounded-xl border border-border bg-surface p-4"><h2>{label("annual")}</h2><p className="text-2xl font-bold" title={annual?.remaining}><bdi dir="ltr">{n(annual?.remaining)}</bdi></p><p>{label("allocated")}: {n(annual?.allocated)} · {label("carried")}: {n(annual?.carried)}</p><p>{label("used")}: {n(annual?.used)} · {label("pending")}: {n(annual?.pending)}</p></div>
      <div className="rounded-xl border border-border bg-surface p-4"><h2>{label("casual")}</h2><p className="text-2xl font-bold"><bdi dir="ltr">{n(data.casual?.used_quota_days)} / {n(data.casual?.max_quota_days)}</bdi></p><p>{label("pending")}: {n(data.casual?.pending_quota_days)}</p></div>
      <div className="rounded-xl border border-border bg-surface p-4"><h2>{label("sick")}</h2><p className="text-2xl font-bold"><bdi dir="ltr">{n(data.sick?.used_sick_days)} / {n(data.sick?.policy_threshold_days??data.sick_allowance_preview??undefined)}</bdi></p><p>{t("balancePolicies.operations.liability")}: {n(data.sick?.total_penalty_deduction_days)}</p><p>{t("balancePolicies.tools.settled")}: {n(data.sick_settled_days)}</p><p>{t("balancePolicies.tools.unsettled")}: {n(data.sick_unsettled_days)}</p></div>
    </div>
      <div className="grid gap-3 sm:grid-cols-3" data-testid="balance-time-counters">
        <div className="rounded-xl border border-border p-4"><h2>{t("balancePolicies.tools.compensatory")}</h2><p>{t("balancePolicies.remaining")}: {n(data.compensatory?.available_hours)} {t("balancePolicies.tools.hours")}</p><p>{label("allocated")}: {n(data.compensatory?.total_earned_hours)} {t("balancePolicies.tools.hours")}</p><p>{label("used")}: {data.compensatory?n(String(Number(data.compensatory.used_as_permission_hours)+Number(data.compensatory.converted_to_leave_hours))):"—"}</p><p>{label("pending")}: {n(data.compensatory?.pending_permission_hours)}</p></div>
        <div className="rounded-xl border border-border p-4"><h2>{t("balancePolicies.tools.regular")}</h2><p>{data.regular_current?.from} → {data.regular_current?.to}</p><p>{t("balancePolicies.remaining")}: {n(data.regular_current?.available_minutes)} {label("minutes")}</p><p>{label("used")}: {n(data.regular_current?.used_minutes)} · {label("pending")}: {n(data.regular_current?.pending_minutes)}</p></div>
        <div className="rounded-xl border border-border p-4"><h2>{t("balancePolicies.tools.overtime")}</h2><p>{label("allocated")}: {data.overtime?.earned_minutes??"—"} {label("minutes")}</p><p>{label("used")}: {data.overtime?.used_minutes??"—"} · {label("pending")}: {data.overtime?.pending_minutes??"—"}</p></div>
      </div>
      {data.regular_periods?.length ? <section className="grid gap-2 rounded-xl border border-border bg-surface p-4" data-testid="balance-cross-year"><h2>{label("crossYear")}</h2><ul className="grid gap-1 text-sm">{regularGroups.map((group) => <li key={group.key} className="flex flex-wrap items-center gap-2 rounded-lg border border-border px-3 py-2"><span dir="ltr" className="text-xs text-foreground-muted">{group.label}</span>{group.shared ? <span className="rounded-full border border-border px-2 py-0.5 text-[11px] font-semibold text-foreground-muted">{label("sharedQuota")}</span> : null}<span>{label("allocated")}: {n(group.allocated)} · {label("used")}: {n(group.used)} · {label("pending")}: {n(group.pending)}</span></li>)}</ul></section> : null}
      {data.qualification ? <section className="rounded-xl border border-border bg-surface p-4" data-testid="balance-qualification"><h2>{label("currentQualification")}</h2><p className="text-sm">{label(data.qualification.kind === "age" ? "age" : "insurance")}{data.qualification.verified_years ? ` · ${data.qualification.verified_years} ${label("years")}` : ""} · <span dir="ltr">{data.qualification.effective_date}</span></p>{data.qualification.evidence ? <p className="text-xs text-foreground-muted">{label("evidence")}: {data.qualification.evidence}</p> : null}</section> : null}
      {data.status_intervals ? <StatusIntervalList intervals={data.status_intervals} onSaved={() => setTick((value) => value + 1)} /> : null}
      {data.next_grants.length ? <section><h2>{label("next")}</h2>{data.next_grants.map(row => <p key={row.from}>{row.from} → {row.until}: {n(row.amount)} {label("days")}{row.requires_review ? ` · ${t("balancePolicies.tools.limited")}` : ""}</p>)}</section> : null}
      {data.exceptions.map(row => <section key={row.id}><p>#{row.id} · {row.start_date.slice(0, 10)}</p><PolicyExceptions items={row.policy_exceptions} /></section>)}
      <section className="rounded-xl border border-border bg-surface p-4" data-testid="balance-history"><h2>{label("history")}</h2>{!data.movements.length ? <p className="text-sm text-foreground-muted">{label("empty")}</p> : <ol className="grid gap-0">{data.movements.map((row) => <li key={row.id} className="relative border-s-2 border-border py-2 ps-4"><span className="absolute -start-[5px] top-4 h-2 w-2 rounded-full bg-foreground-muted" /><p className="text-xs text-foreground-muted" dir="ltr">{row.date}{row.from ? ` · ${row.from}${row.to ? ` → ${row.to}` : ""}` : ""}</p><p className="text-sm"><span className="font-medium">{movementLabel(row.kind)}</span> <span className="text-xs text-foreground-muted">{bucketLabel(row.bucket)}</span></p><p className="text-sm" title={row.amount}><bdi dir="ltr">{n(row.amount)}</bdi> {label(row.unit)}{row.explanation?.counter_before !== undefined ? <span className="ms-2 rounded-full border border-border px-2 py-0.5 text-[11px] text-foreground-muted">{label("before")} {n(row.explanation.counter_before)} → {label("after")} {n(row.explanation.counter_after)} {t(`balancePolicies.tools.${row.counter_unit}`)}</span> : null}</p>{row.reason ? <p className="text-xs text-foreground-muted">{row.reason}</p> : null}{row.can_cancel ? <Button type="button" variant="ghost" onClick={() => { setCancelTarget(row.id); document.getElementById("balance-administrative")?.scrollIntoView({ behavior: "smooth", block: "start" }); }}>{label("cancelMovement")}</Button> : null}{row.internal_note ? <p className="text-xs text-foreground-muted">{label("internalNote")}: {row.internal_note}</p> : null}</li>)}</ol>}</section>
    </> : null}
    {awards || manage ? <BalanceAdministrative key={employee} employee={employee} awards={awards} emergency={manage} cancelTarget={cancelTarget} rows={data?.movements ?? []} onSaved={() => setTick(value => value + 1)} /> : null}
    {manage ? <StatusIntervals manage={manage} employee={employee} onSaved={() => setTick((value) => value + 1)} /> : null}
    {manage ? <BalanceReviewItems manage={manage} onSaved={() => setTick((value) => value + 1)} /> : null}
    {manage ? <section className="grid gap-3 rounded-xl border border-border bg-surface p-4" data-testid="balance-management">
      <SelectField id="ba-admin-action" label={t("balancePolicies.tools.action")} value={admin} onChange={setAdmin} options={["adjustment","grants","qualification","correctQualification","sickSettlement"].map(value=>({value,label:label(value)}))} />
      {admin === "adjustment" ? <><h2>{label("adjustment")}</h2><p>{label("adjustNote")}</p>
      <TextField id="ba-date" type="date" label={label("effective")} value={date} onChange={value => { setDate(value); invalidate(); }} />
      <TextField id="ba-amount" type="number" label={label("amount")} value={amount} onChange={value => { setAmount(value); invalidate(); }} />
      <TextAreaField id="ba-reason" label={label("reason")} value={reason} onChange={value => { setReason(value); invalidate(); }} required />
      <Button type="button" disabled={busy || !date || !amount || !data || reason.trim().length < 5} onClick={() => void adjust(false)}>{label("preview")}</Button>
      {preview ? <div><BalanceCorrectionEffects effects={preview.effects}/><p>{label("before")}: {n(preview.before)} → {label("after")}: {n(preview.after)}</p><Button type="button" disabled={busy} onClick={() => void adjust(true)}>{label("confirm")}</Button></div> : null}
      <Button type="button" variant="ghost" disabled={busy || !date} onClick={() => void run("balances/grants", { as_of: date })}>{label("grants")}</Button></> : null}
      {admin === "qualification" ? <><h2>{label("qualification")}</h2><p>{label("qualificationNote")}</p>
      <SelectField id="ba-qualification" label={label("qualification")} value={kind} onChange={setKind} options={[{ value: "insurance", label: label("insurance") }, { value: "age", label: label("age") }]} />
      {kind === "insurance" ? <TextField id="ba-years" type="number" label={label("years")} value={years} onChange={setYears} /> : null}
      <TextAreaField id="ba-evidence" label={label("evidence")} value={evidence} onChange={setEvidence} required />
      <Button type="button" disabled={busy || !date || evidence.trim().length < 10 || reason.trim().length < 5 || (kind === "insurance" && !years)} onClick={() => void run("balances/qualifications", { effective_date: date, kind, verified_years: years || null, evidence, reason, source_key: crypto.randomUUID() })}>{label("saveQualification")}</Button></> : null}
      {admin === "correctQualification" && data?.qualification ? <><h2>{label("correctQualification")}</h2><p>{label("correctQualificationNote")}</p>
        <TextField id="ba-qc-date" type="date" label={label("effective")} value={qcDate} onChange={value => { setQcDate(value); setQcPreview(null); }} />
        <SelectField id="ba-qc-kind" label={label("qualification")} value={qcKind} onChange={value => { setQcKind(value); setQcPreview(null); }} options={[{ value: "insurance", label: label("insurance") }, { value: "age", label: label("age") }]} />
        {qcKind === "insurance" ? <TextField id="ba-qc-years" type="number" label={label("years")} value={qcYears} onChange={value => { setQcYears(value); setQcPreview(null); }} /> : null}
        <TextAreaField id="ba-qc-evidence" label={label("evidence")} value={qcEvidence} onChange={value => { setQcEvidence(value); setQcPreview(null); }} required />
        <TextAreaField id="ba-qc-reason" label={label("reason")} value={qcReason} onChange={value => { setQcReason(value); setQcPreview(null); }} required />
        {!qcPreview ? <Button type="button" disabled={busy || !qcDate || qcEvidence.trim().length < 10 || qcReason.trim().length < 5 || (qcKind === "insurance" && !qcYears)} onClick={() => void correctQualification(false)}>{label("preview")}</Button> : null}
        {qcPreview ? <div className="grid gap-1 rounded-lg border border-border p-3 text-sm" data-testid="qualification-correction-preview"><p className="text-xs text-foreground-muted">{t("balancePolicies.review.previewNote")}</p>{(qcPreview.rows ?? []).length ? (qcPreview.rows ?? []).map((row, i) => <p key={i}>{t("balancePolicies.review.policyDifference")}: <span dir="ltr">{row.from} → {row.to}</span>: {row.amount} {label("days")}</p>) : <p>{t("balancePolicies.review.noEffect")}</p>}{(qcPreview.blocked ?? []).length ? <div role="alert" className="text-danger">{(qcPreview.blocked ?? []).map(code => <p key={code}>{code}</p>)}</div> : <Button type="button" disabled={busy} onClick={() => void correctQualification(true)}>{label("confirm")}</Button>}</div> : null}</> : null}
      {admin === "sickSettlement" ? <><h2>{label("sickSettlement")}</h2><p>{label("sickSettlementNote")}</p>
      <div className="grid gap-3 sm:grid-cols-3"><TextField id="ba-ss-year" type="number" label={label("year")} value={ssYear} onChange={v => { setSsYear(v); setSsPreview(null); }} /><TextField id="ba-ss-annual" type="number" label={label("annualRestore")} value={ssAnnual} onChange={v => { setSsAnnual(v); setSsPreview(null); }} /><TextField id="ba-ss-payroll" type="number" label={label("payrollReverse")} value={ssPayroll} onChange={v => { setSsPayroll(v); setSsPreview(null); }} /></div>
      <TextAreaField id="ba-ss-evidence" label={label("evidence")} value={ssEvidence} onChange={v => { setSsEvidence(v); setSsPreview(null); }} required />
      {!ssPreview ? <Button type="button" disabled={busy || !ssYear || ssAnnual === "" || ssPayroll === "" || ssEvidence.trim().length < 10} onClick={() => void sickCorrection(false)}>{label("preview")}</Button> : null}
      {ssPreview ? <div className="grid gap-2 rounded-lg border border-border p-3 text-sm" data-testid="sick-correction-preview">
        <p className="text-xs text-foreground-muted">{t("balancePolicies.review.previewNote")}</p>
        {ssPreview.reason ? <p>{ssPreview.reason === "nothing_to_correct" ? t("balancePolicies.v7.sickNothingToCorrect") : ssPreview.reason}</p> : <p>
          {label("sickSettled")}: <bdi>{exactDays(ssPreview.settled_days)}</bdi> · {label("overSettled")}: <bdi>{exactDays(ssPreview.excess_days)}</bdi> · {label("annualRestore")}: <bdi>{exactDays(ssPreview.annual_restore_days)}</bdi> · {label("payrollReverse")}: <bdi>{exactDays(ssPreview.payroll_reverse_days)}</bdi>
        </p>}
        {ssPreview.affected_years?.length ? <div className="overflow-x-auto" data-testid="sick-correction-consequences">
          <table className="w-full text-start">
            <caption className="text-start font-medium">{t("balancePolicies.v7.affectedYears")}</caption>
            <thead><tr>{[label("year"), label("annualRemaining"), label("carried"), label("payrollPeriod"), t("balancePolicies.v7.payrollDays"), t("balancePolicies.v7.liability")].map(heading => <th key={heading} scope="col" className="p-2 text-start">{heading}</th>)}</tr></thead>
            <tbody>{ssPreview.affected_years.map(row => <tr key={row.year} className="border-t border-border" data-testid={`sick-correction-year-${row.year}`}>
              <th scope="row" className="p-2 text-start">{row.year}</th>
              <td className="p-2 whitespace-nowrap"><bdi dir="ltr">{exactDays(row.annual.before?.remaining_days)} → {exactDays(row.annual.after?.remaining_days)}</bdi></td>
              <td className="p-2 whitespace-nowrap"><bdi dir="ltr">{exactDays(row.annual.before?.carried_over_days)} → {exactDays(row.annual.after?.carried_over_days)}</bdi></td>
              <td className="p-2"><bdi>{row.payroll.period}</bdi></td>
              <td className="p-2 whitespace-nowrap"><bdi dir="ltr">{exactDays(row.payroll.before)} → {exactDays(row.payroll.after)}</bdi></td>
              <td className="p-2 whitespace-nowrap"><bdi dir="ltr">{exactDays(row.settlement.before?.liability)} → {exactDays(row.settlement.after?.liability)}</bdi></td>
            </tr>)}</tbody>
          </table>
        </div> : null}
        {(ssPreview.blocks ?? []).length ? <div role="alert" className="text-danger" data-testid="sick-correction-blocks"><p>{label("sickBlocked")}</p>{(ssPreview.blocks ?? []).map((code) => <p key={code}>{code === "sick_year_open" ? label("sickYearOpen") : code}</p>)}</div> : null}
        <div className="flex gap-2"><Button type="button" disabled={busy || ssPreview.can_apply !== true} onClick={() => void sickCorrection(true)}>{label("confirm")}</Button><Button type="button" variant="ghost" disabled={busy} onClick={() => setSsPreview(null)}>{label("back")}</Button></div>
      </div> : null}</> : null}
    </section> : null}
    {manage && data ? <BalanceTools correct={correct} key={`tools-${employee}-${year}`} employee={employee} year={Number(year||data.year)} onSaved={()=>setTick(v=>v+1)} /> : null}
    {manage ? <BalanceCutover manage={manage} onSaved={() => setTick(value => value + 1)} /> : null}
    {imports ? <BalanceImport/> : null}
    {viewOthers && data ? <BalanceExceptions year={Number(year||data.year)} tick={tick}/> : null}
  </div>;
}
