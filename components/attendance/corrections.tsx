"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Failure, field, Pager, stamp } from "./attendance";
import { errorCode, request, requestKey, timePair, useAttendance, type Batch, type Correction, type CorrectionPlan, type Day, type Detail, type Page, type Person, type Punch } from "./attendance-data";
import type { Label } from "./copy";

export function InlinePunch({ day, date, punch, state, l, dismiss, saved }: {
  day: Day; date: string; punch: Punch; state: number[]; l: Label; dismiss: () => void; saved: () => void;
}) {
  const [value, setValue] = useState(day[punch] ?? "");
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState<"" | "keep" | "reject">("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [latest, setLatest] = useState<Detail | null>(null);
  const key = useRef<{ fingerprint: string; key: string } | null>(null);
  const sending = useRef(false);
  const needsDecision = (latest ? !!latest.proposals?.length : day.status === "review") || error === "correction_resolution";
  const current = latest ? latest.effective?.[punch] ?? null : day[punch];
  const currentState = latest?.state ?? state;

  async function save() {
    const input: Correction = { action: "edit", employee: day.id, date, field: punch, current, value: value || null, ...(pending && { pending }) };
    const fingerprint = JSON.stringify([input, reason, currentState]);
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError("");
    if (key.current?.fingerprint !== fingerprint) key.current = { fingerprint, key: requestKey() };
    try {
      await request("corrections/apply", { ...input, reason, state: currentState, request_key: key.current.key });
      saved();
    } catch (failure) {
      setError(errorCode(failure));
    } finally {
      setBusy(false);
      sending.current = false;
    }
  }

  async function refresh() {
    setBusy(true);
    try {
      setLatest(await request<Detail>("days/" + day.id + "?date=" + date));
      setPending("");
      setError("");
    } catch (failure) {
      setError(errorCode(failure));
    } finally {
      setBusy(false);
    }
  }

  return <form className="w-full max-w-[calc(100vw-4rem)] space-y-2 rounded-lg bg-surface-muted p-3 text-sm sm:max-w-lg" onSubmit={(event) => {
    event.preventDefault();
    void save();
  }} onKeyDown={(event) => { if (event.key === "Escape" && !busy) dismiss(); }}>
    <p className="font-semibold">{day.name} · {l(punch === "clock_in" ? "clockIn" : "clockOut")} · {l("currentValue")} <bdi>{current ?? "—"}</bdi></p>
    <div className="flex flex-wrap gap-2">
      <label className="grid gap-1">{l("timeValue")}<input className={field} type="time" value={value} onChange={(e) => setValue(e.target.value)} autoFocus /></label>
      <label className="grid min-w-0 flex-1 basis-36 gap-1">{l("reason")}<input className={field} required maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
    </div>
    {needsDecision && <label className="grid gap-1">{l("pendingProposal")}<select className={field} required value={pending} onChange={(e) => setPending(e.target.value as typeof pending)}>
      <option value="">{l("chooseResolution")}</option><option value="keep">{l("keepPending")}</option><option value="reject">{l("rejectPending")}</option>
    </select></label>}
    {error && <Failure code={error} l={l} retry={error === "preview_stale" ? refresh : undefined} />}
    <div className="flex gap-2"><Button loading={busy} disabled={!reason.trim() || (needsDecision && !pending) || error === "preview_stale"}>{l("save")}</Button>
      <Button variant="ghost" type="button" disabled={busy} onClick={dismiss}>{l("cancel")}</Button></div>
  </form>;
}

export type ReportAction = "move" | "reverse" | "replace" | "prospective" | "historical" | "recover" | "repair" | "withdraw";
type ReportDraft = { action: ReportAction; report: Batch; row?: number };
export type CorrectionDraft = Correction | ReportDraft;

export function ReviewCorrection({ draft, l, saved, dismiss }: { draft: CorrectionDraft; l: Label; saved: () => void; dismiss: () => void }) {
  const [reason, setReason] = useState("");
  const [newDate, setNewDate] = useState("");
  const [dateConfirmed, setDateConfirmed] = useState(false);
  const [resolution, setResolution] = useState<"" | "keep" | "incoming">("");
  const [pending, setPending] = useState<"" | "keep" | "reject">("");
  const [target, setTarget] = useState<Person | null>(null);
  const [clockIn, setClockIn] = useState("");
  const [clockOut, setClockOut] = useState("");
  const [replacement, setReplacement] = useState(0);
  const [result, setResult] = useState<{ input: string; plan: CorrectionPlan; key: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const report = "report" in draft && typeof draft.report === "object" ? draft.report : null;
  const options = useAttendance<Page<Batch>>(report && draft.action === "replace" ? "imports?date=" + report.effective_date : null);

  let input: Correction | null = null;
  if ("employee" in draft) {
    input = { ...draft, ...(draft.action === "restore" && pending && { pending }) };
  } else if (report) {
    const base = { report: report.id, ...(resolution && { resolution }) };
    if (draft.action === "reverse") input = { ...base, action: draft.action };
    if (draft.action === "withdraw" && "row" in draft && draft.row) input = { ...base, action: draft.action, source_row: draft.row };
    if (draft.action === "move" && newDate && dateConfirmed) input = { ...base, action: draft.action, new_date: newDate, date_confirmed: true };
    if (draft.action === "replace" && replacement) input = { ...base, action: draft.action, replacement };
    if ((draft.action === "prospective" || draft.action === "historical" || draft.action === "recover") && "row" in draft && draft.row && target) {
      input = { ...base, action: draft.action, source_row: draft.row, target: target.id };
    }
    if (draft.action === "repair" && "row" in draft && draft.row && target) {
      input = { ...base, action: "repair", source_row: draft.row, target: target.id, clock_in: clockIn || null, clock_out: clockOut || null };
    }
  }
  const fingerprint = JSON.stringify(input);
  const currentPlan = result?.input === fingerprint ? result : null;
  const impact = currentPlan?.plan ?? result?.plan;
  const [impactPage, setImpactPage] = useState(1);

  async function submit(apply: boolean) {
    if (!input || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      if (apply && currentPlan) {
        await request("corrections/apply", { ...input, reason, request_key: currentPlan.key, token: currentPlan.plan.token, state: currentPlan.plan.state });
        saved();
      } else {
        const plan = await request<CorrectionPlan>("corrections/preview", input);
        setResult({ input: fingerprint, plan, key: requestKey() });
        setImpactPage(1);
      }
    } catch (failure) {
      const code = errorCode(failure);
      setError(code);
      if (code === "preview_stale" || code === "proposal_superseded") setResult(null);
    } finally {
      setBusy(false);
      inFlight.current = false;
    }
  }

  return <section className="space-y-3 rounded-lg border border-border bg-surface-muted p-3 text-sm">
    <h3 className="font-semibold">{l(draft.action)} {report && <bdi>· {report.effective_date}</bdi>}{"employee" in draft && <bdi>· {draft.date}</bdi>}</h3>
    {draft.action === "move" && <div className="space-y-2">
      <label className="grid gap-1">{l("newDate")}<input className={field} type="date" value={newDate} onChange={(e) => { setNewDate(e.target.value); setDateConfirmed(false); }} /></label>
      <label className="flex items-center gap-2"><input type="checkbox" checked={dateConfirmed} onChange={(e) => setDateConfirmed(e.target.checked)} />{l("confirmNewDate")}</label>
    </div>}
    {draft.action === "replace" && <label className="grid gap-1">{l("replacement")}
      <select className={field} value={replacement} onChange={(e) => setReplacement(Number(e.target.value))}><option value={0}>{l("chooseResolution")}</option>
        {options?.value?.data.filter((batch) => batch.active && batch.id !== report?.id).map((batch) =>
          <option key={batch.id} value={batch.id}>{l("revision")} {batch.revision} · {batch.effective_date} · {batch.actor}</option>)}</select>
      {options?.value?.data.filter((batch) => batch.active && batch.id !== report?.id).length === 0 && <span>{l("replacement_report")}</span>}
    </label>}
    {report && ["prospective", "historical", "recover", "repair"].includes(draft.action) && <RosterChoice l={l} date={report.effective_date} chosen={target} choose={setTarget} />}
    {draft.action === "repair" && <div className="flex flex-wrap gap-2">
      <label className="grid gap-1">{l("clockIn")}<input className={field} type="time" value={clockIn} onChange={(e) => setClockIn(e.target.value)} /></label>
      <label className="grid gap-1">{l("clockOut")}<input className={field} type="time" value={clockOut} onChange={(e) => setClockOut(e.target.value)} /></label>
    </div>}
    {draft.action === "restore" && Boolean(impact?.proposals.length) && <label className="grid gap-1">{l("pendingProposal")}
      <select className={field} value={pending} onChange={(e) => setPending(e.target.value as typeof pending)}>
        <option value="">{l("chooseResolution")}</option><option value="keep">{l("keepPending")}</option><option value="reject">{l("rejectPending")}</option>
      </select></label>}
    {Boolean(impact?.conflicts.length) && <div className="space-y-1">
      <p className="font-medium">{l("sourceConflicts")} · {impact?.conflicts.length}</p>
      <p>{l("preservedManual")}</p>
      <label className="grid gap-1">{l("chooseResolution")}<select className={field} value={resolution} onChange={(e) => setResolution(e.target.value as typeof resolution)}>
        <option value="">{l("chooseResolution")}</option><option value="keep">{l("keepDestination")}</option><option value="incoming">{l("useSource")}</option>
      </select></label>
    </div>}
    {impact && <div className="space-y-2">
      {impact.mapping && <p><strong>{impact.mapping.name}</strong> · {impact.mapping.prior_name ?? "—"} → {impact.mapping.target_name}
        {" · "}{l("version")} {impact.mapping.before?.version ?? "—"} → {impact.mapping.version}</p>}
      <p className="font-semibold">{l("affectedDays")} · {impact.impact.length}</p>
      <ul className="max-h-56 divide-y divide-border overflow-auto">{impact.impact.slice((impactPage - 1) * 20, impactPage * 20).map((item) =>
        <li className="py-1" key={item.employee + ":" + item.date}>{item.name} · <bdi>{item.date}</bdi><br />
          <bdi>{timePair(item.before.clock_in, item.before.clock_out)} → {timePair(item.projection.clock_in, item.projection.clock_out)}</bdi>
        </li>)}</ul>
      <Pager page={{ current_page: impactPage, last_page: Math.ceil(impact.impact.length / 20), total: impact.impact.length }} setPage={setImpactPage} l={l} />
    </div>}
    <label className="grid gap-1">{l("reason")}<textarea className={field + " py-2"} required maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
    {error && <Failure l={l} code={error} />}
    <div className="flex flex-wrap gap-2">
      {currentPlan?.plan.ready ? <Button loading={busy} disabled={!reason.trim()} onClick={() => submit(true)}>{l("saveCorrection")}</Button>
        : <Button loading={busy} disabled={!input || Boolean(currentPlan && !currentPlan.plan.ready)} onClick={() => submit(false)}>{l("previewCorrection")}</Button>}
      <Button variant="ghost" disabled={busy} onClick={dismiss}>{l("cancel")}</Button>
    </div>
  </section>;
}

function RosterChoice({ date, chosen, choose, l }: { date: string; chosen: Person | null; choose: (person: Person | null) => void; l: Label }) {
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const rows = useAttendance<Page<Person>>(chosen ? null : "roster?" + new URLSearchParams({ date, q, page: String(page) }));
  if (chosen) return <div className="flex flex-wrap items-center gap-2">
    <strong>{[chosen.name, chosen.code, chosen.department].filter(Boolean).join(" · ")}</strong>
    <Button variant="ghost" onClick={() => choose(null)}>{l("changeMapping")}</Button>
  </div>;
  return <div className="space-y-2">
    <input className={field + " w-full"} aria-label={l("search")} placeholder={l("search")} value={q} maxLength={100}
      onChange={(e) => { setQ(e.target.value); setPage(1); }} />
    {rows?.error && <Failure l={l} code={rows.error} />}
    <div className="max-h-36 space-y-1 overflow-y-auto">{rows?.value?.data.map((person) => <button type="button" key={person.id}
      className="block w-full rounded px-2 py-1 text-start hover:bg-surface focus-visible:outline-2 focus-visible:outline-brand-accent" onClick={() => choose(person)}>
      {[person.name, person.code, person.department].filter(Boolean).join(" · ")}
    </button>)}</div>
    {rows?.value && <Pager l={l} page={rows.value} setPage={setPage} />}
  </div>;
}

export function CorrectionHistoryRows({ rows, employee, date, l, timezone, locale, manage, select }: {
  rows: NonNullable<import("./attendance-data").Detail["corrections"]>; employee: number; date: string; l: Label; timezone: string; locale: string;
  manage: boolean; select: (action: Correction) => void;
}) {
  if (!rows.length) return null;
  return <details className="rounded-lg border border-border p-3 text-sm">
    <summary className="font-semibold">{l("correctionHistory")}</summary>
    <ul className="divide-y divide-border">{rows.map((row) => <li className="space-y-1 py-2" key={row.id}>
      <p>{l(row.action)} · {row.actor} · {stamp(row.created_at, timezone, locale)}</p>
      <p>{row.reason}</p>
      {row.impact && <p><bdi>{timePair(row.impact.before.clock_in, row.impact.before.clock_out)} → {timePair(row.impact.projection.clock_in, row.impact.projection.clock_out)}</bdi></p>}
      {manage && row.impact && (["clock_in", "clock_out"] as const).filter((key) => row.impact?.before[key] !== row.impact?.projection[key]).map((punch) =>
        <Button key={punch} variant="ghost" onClick={() => select({ action: "restore", employee, date, field: punch, previous: row.id })}>
          {l("restore")} · {l(punch === "clock_in" ? "clockIn" : "clockOut")}
        </Button>)}
    </li>)}</ul>
  </details>;
}
