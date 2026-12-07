"use client";

import { useRef, useState } from "react";
import { FileSpreadsheet, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { AttendanceError, errorCode, request, requestKey, timePair, useAttendance, type Batch, type Decision, type Page, type Person, type Plan, type Preview, type PreviewRow } from "./attendance-data";
import { Failure, Pager, field } from "./attendance";
import type { Label } from "./copy";

type UploadFile = {
  id: string; file: File; date: string; confirmed: boolean; full: boolean; error?: string;
  preview?: Preview; decisions: Decision[]; targets?: Record<number, Person>; errorRow?: number; plan?: Plan; groupsConfirmed?: boolean; partial: boolean; requestKey: string;
  result?: { batch: Batch; replayed: boolean }; stale?: boolean;
};
type Stage = "upload" | "reviewStep" | "confirm";
type Filter = "needsMapping" | "changed" | "invalid" | "unchanged" | "all";
const changeOutcomes = new Set(["conflict", "manual_conflict", "revised", "revised_retained", "filled", "filled_retained", "omitted_value", "reversed_combination"]);
const acceptedOutcomes = new Set(["new", "unchanged", "filled", "revised"]);
const rowLimit = 20;

function employeeLabel(person: Person) {
  return [person.name, person.code, person.department].filter(Boolean).join(" · ");
}

export function ImportWizard({ l, today, maxDate, timezone, onClose, onApplied }: {
  l: Label; today: string; maxDate: string; timezone: string; onClose: () => void; onApplied: (message: string) => void;
}) {
  const [files, setFiles] = useState<UploadFile[]>([]);
  const [active, setActive] = useState("");
  const [stage, setStage] = useState<Stage>("upload");
  const [pending, setPending] = useState(false);
  const [filter, setFilter] = useState<Filter | null>(null);
  const [page, setPage] = useState(1);
  const [pick, setPick] = useState<PreviewRow | null>(null);
  const [pendingDecisions, setPendingDecisions] = useState<Decision[] | null>(null);
  const [tooMany, setTooMany] = useState(false);
  const guard = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const selected = files.find((item) => item.id === active);
  const preview = selected?.preview;
  const plan = selected?.plan;
  const decisions = new Map((pendingDecisions ?? selected?.decisions)?.map((item) => [item.row, item]));
  const planRows = new Map(plan?.rows.map((row) => [row.row, row]));

  function add(list: FileList | File[]) {
    if (pending) return;
    const additions = Array.from(list);
    setTooMany(files.length + additions.length > 10);
    setFiles((current) => [...current, ...additions.map((file) => ({
      id: requestKey(), file, date: today, full: false, confirmed: false, decisions: [], partial: false,
      requestKey: requestKey(), error: !/\.(xls|xlsx)$/i.test(file.name) ? "unsupported_workbook" : file.size > 2097152 ? "workbook_limit" : undefined,
    }))].slice(0, 10));
  }

  function update(id: string, values: Partial<UploadFile>) {
    setFiles((current) => current.map((item) => item.id === id ? { ...item, ...values } : item));
  }

  function select(id: string) {
    setActive(id);
    setPage(1);
    setFilter(null);
  }

  function resetPlan(id: string, selectedDecisions: Decision[]) {
    update(id, { decisions: selectedDecisions, plan: undefined, partial: false, requestKey: requestKey(), error: undefined });
  }

  async function run(action: () => Promise<void>) {
    if (guard.current) return;
    guard.current = true;
    setPending(true);
    try { await action(); } finally { guard.current = false; setPending(false); }
  }

  function editFile(item: UploadFile, values: Partial<UploadFile>) {
    update(item.id, { ...values, preview: undefined, plan: undefined, groupsConfirmed: false, decisions: [], partial: false, stale: false, requestKey: requestKey() });
  }

  const candidates = files.filter((item) => !item.result && !item.preview && item.confirmed && item.full && item.date && item.date <= maxDate
    && /\.(xls|xlsx)$/i.test(item.file.name) && item.file.size <= 2097152);

  async function previewFiles() {
    await run(async () => {
      let first = files.find((item) => item.preview && !item.result)?.id;
      for (const item of candidates) {
        const body = new FormData();
        body.set("file", item.file);
        body.set("date", item.date);
        body.set("date_confirmed", "1");
        body.set("full_company", "1");
        try {
          const data = await request<Preview>("previews", body);
          update(item.id, { preview: data, error: undefined });
          first ??= item.id;
        } catch (error) {
          update(item.id, { error: errorCode(error) });
        }
      }
      if (first) { select(first); setStage("reviewStep"); }
    });
  }

  async function prepare(item: UploadFile, revised?: Decision[]) {
    if (!item.preview) return;
    const source = item.preview;
    await run(async () => {
      try {
        const choices = revised ?? item.decisions;
        const data = await request<Plan>("previews/" + source.id + "/plan", { token: source.token, decisions: choices, groups_confirmed: item.groupsConfirmed ?? false });
        update(item.id, { plan: data, decisions: choices, error: undefined, ...(revised ? { partial: false, requestKey: requestKey() } : {}) });
        setStage("confirm");
      } catch (error) {
        const code = errorCode(error);
        update(item.id, { error: code, errorRow: error instanceof AttendanceError ? error.row : undefined, stale: code === "preview_stale" });
      } finally {
        setPendingDecisions(null);
      }
    });
  }

  async function refresh(item: UploadFile) {
    if (!item.preview) return;
    const source = item.preview;
    await run(async () => {
      try {
        const data = await request<Preview>("previews/" + source.id);
        update(item.id, { preview: data, plan: undefined, stale: false, error: undefined, partial: false, requestKey: requestKey() });
        setFilter(null);
        setPage(1);
        setStage("reviewStep");
      } catch (error) {
        const code = errorCode(error);
        update(item.id, { error: code, ...(code === "not_found" ? { preview: undefined, plan: undefined, stale: false } : {}) });
        if (code === "not_found") setStage("upload");
      }
    });
  }

  async function apply() {
    const ready = files.filter((item) => !item.result && !item.stale && item.preview && item.plan
      && (item.preview.same_file || item.partial || !(item.plan.unresolved || item.plan.gap)));
    await run(async () => {
      let message = "";
      for (const item of ready) {
        try {
          const data = await request<NonNullable<UploadFile["result"]>>("previews/" + item.preview!.id + "/apply", {
            token: item.preview!.token, plan_token: item.plan!.token, request_key: item.requestKey, partial: item.partial, decisions: item.decisions,
          });
          update(item.id, { result: data, error: undefined });
          message = data.replayed ? "replay" : "savedResult";
        } catch (error) {
          const code = errorCode(error);
          update(item.id, { error: code, stale: code === "preview_stale" });
        }
      }
      if (message) onApplied(message);
    });
  }

  const defaultFilter: Filter = preview?.rows.some((row) => !row.issue && (decisions.get(row.row)?.skip || (!row.mapped && !decisions.has(row.row)))) ? "needsMapping"
    : preview?.rows.some((row) => row.issue) ? "invalid" : preview?.rows.some((row) => changeOutcomes.has(row.change)) ? "changed" : "all";
  const filters: Filter[] = ["needsMapping", "changed", "invalid", "unchanged", "all"];
  function matches(row: PreviewRow, key: Filter) {
    if (key === "needsMapping") return !row.issue && (Boolean(decisions.get(row.row)?.skip) || (!row.mapped && !decisions.get(row.row)?.employee_id));
    if (key === "changed") return changeOutcomes.has(planRows.get(row.row)?.outcome ?? row.change);
    if (key === "invalid") return Boolean(row.issue);
    if (key === "unchanged") return row.change === "unchanged";
    return true;
  }
  const shown = preview?.rows.filter((row) => matches(row, filter ?? defaultFilter)) ?? [];
  const summary = preview?.rows.reduce((count, row) => {
    if (!row.issue && row.clock_in && row.clock_out) count.complete++;
    if (!row.issue && (!row.clock_in || !row.clock_out)) count.missing++;
    return count;
  }, { complete: 0, missing: 0 });
  const canApply = files.some((item) => item.plan && item.preview && !item.result && !item.stale
    && (item.preview.same_file || item.partial || !(item.plan.unresolved || item.plan.gap)));

  return <Modal open side title={l("import")} onClose={onClose} pending={pending} dirty={files.some((item) => !item.result)}>
    <div className="space-y-4">
      <ol className="grid grid-cols-3 gap-1 text-sm">
        {(["upload", "reviewStep", "confirm"] as const).map((step) => <li key={step} aria-current={stage === step ? "step" : undefined}
          className={"rounded-lg px-2 py-2 text-center " + (stage === step ? "bg-surface-muted font-bold text-foreground" : "text-foreground-muted")}>{l(step)}</li>)}
      </ol>
      {stage === "upload" ? <>
        <div className="rounded-xl border border-dashed border-border bg-surface-muted p-5 text-center" onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => { event.preventDefault(); add(event.dataTransfer.files); }}>
          <Upload aria-hidden className="mx-auto mb-2" size={22} /><p className="font-medium">{l("drop")}</p>
          <p className="mb-3 text-xs text-foreground-muted">{l("supported")}</p>
          <input ref={input} className="sr-only" tabIndex={-1} type="file" accept=".xls,.xlsx" multiple aria-label={l("browse")}
            onChange={(event) => { if (event.target.files) add(event.target.files); event.target.value = ""; }} />
          <Button variant="ghost" disabled={pending} onClick={() => input.current?.click()}>{l("browse")}</Button>
        </div>
        {tooMany && <Failure code="workbook_limit" l={l} />}
        <p className="text-sm text-foreground-muted">{l("tenantDate")} · <bdi>{timezone}</bdi></p>
        {files.map((item) => <div key={item.id} className="space-y-2 rounded-lg border border-border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><p className="flex min-w-0 items-center gap-2 text-sm font-semibold"><FileSpreadsheet aria-hidden size={17} /><bdi className="break-all">{item.file.name}</bdi></p>
            {!item.result && <Button variant="ghost" disabled={pending} onClick={() => setFiles((current) => current.filter((entry) => entry.id !== item.id))}>{l("remove")}</Button>}</div>
          {item.result ? <p role="status">{l(item.result.replayed ? "replay" : "savedResult")}</p> : <>
            <label className="flex flex-wrap items-center gap-2 text-sm">{l("date")} <input className={field} type="date" max={maxDate} value={item.date} disabled={pending}
              onChange={(event) => editFile(item, { date: event.target.value, confirmed: false })} /></label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={item.confirmed} disabled={pending} onChange={(event) => editFile(item, { confirmed: event.target.checked })} />{l("confirmDate")}</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={item.full} disabled={pending} onChange={(event) => editFile(item, { full: event.target.checked })} />{l("scope")}</label>
            {item.error && <Failure code={item.error} l={l} />}
          </>}
        </div>)}
        <Button loading={pending} disabled={!candidates.length && !files.some((item) => item.preview && !item.result)} onClick={previewFiles}>{l(pending ? "checking" : "goReview")}</Button>
      </> : <>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" disabled={pending} onClick={() => setStage("upload")}>{l("back")}</Button>
          {files.filter((item) => item.preview || item.result).map((item) => <Button variant="ghost" key={item.id} disabled={pending}
            aria-pressed={item.id === active} onClick={() => { select(item.id); setStage(item.plan ? "confirm" : "reviewStep"); }}>
            <span className="max-w-40 truncate"><bdi>{item.file.name}</bdi></span><bdi>{item.date}</bdi>{item.result && <span aria-label={l("savedResult")}>✓</span>}</Button>)}
        </div>
        {files.some((item) => item.error && !item.preview) && <p className="text-sm text-foreground-muted">{l("ignored")}</p>}
        {selected?.error && <><Failure code={selected.error} l={l} />{selected.errorRow && <p className="text-sm">{l("row")} {selected.errorRow} · {selected.preview?.rows.find((row) => row.row === selected.errorRow)?.name}</p>}</>}
        {selected?.stale && <><p className="text-sm">{l("stale")}</p><Button variant="ghost" loading={pending} onClick={() => refresh(selected)}>{l("reloadReview")}</Button></>}
        {selected?.result ? <div role="status" className="rounded-lg border border-border p-3">
          <p className="font-semibold">{l(selected.result.replayed ? "replay" : "savedResult")}</p>
          <p>{l("revision")} {selected.result.batch.revision} · {l("mapped")} {selected.result.batch.mapped_count} · {l("unresolved")} {selected.result.batch.unresolved_count}</p>
          <Button variant="ghost" className="mt-2" onClick={onClose}>{l("viewResults")}</Button>
        </div> : preview && selected && stage === "reviewStep" ? <>
        <div className="space-y-2 rounded-lg border border-border p-3 text-sm">
            <p className="font-semibold"><bdi>{preview.date}</bdi> · {l(preview.format)} · {l(preview.same_file ? "duplicate" : "provisional")}</p>
            <p>{l("rows")} {preview.rows.length} · {l("complete")} {summary?.complete} · {l("missing")} {summary?.missing} · {l("mapped")} {preview.rows.filter((row) => !row.issue && (row.mapped || decisions.get(row.row)?.employee_id)).length} · {l("gap")} {preview.coverage_gap}</p>
            <details><summary>{l("groups")} ({preview.groups.length}) · {l("blanks")} {preview.blank}</summary><ul className="mt-1 space-y-1">{preview.groups.map((group) => <li key={group.row}>{group.name}</li>)}</ul></details>
            {preview.groups.length > 0 && <label className="flex items-center gap-2"><input type="checkbox" checked={selected.groupsConfirmed ?? false}
              disabled={pending} onChange={(event) => update(selected.id, { groupsConfirmed: event.target.checked, plan: undefined })} />{l("confirmGroups")}</label>}
          </div>
          <Button variant="ghost" disabled={pending || !preview.rows.some((row) => row.suggestion && !decisions.has(row.row))}
            onClick={() => {
              const suggestions = preview.rows.flatMap((row) => row.suggestion && !decisions.has(row.row) ? [{ row: row.row, employee_id: row.suggestion.id }] : []);
              resetPlan(selected.id, [...selected.decisions, ...suggestions]);
            }}>{l("suggestions")}</Button>
          <div className="flex flex-wrap gap-1">{filters.map((key) => <button key={key} type="button" aria-pressed={(filter ?? defaultFilter) === key}
            className={field + ((filter ?? defaultFilter) === key ? " font-bold ring-2 ring-brand-accent" : "")}
            onClick={() => { setFilter(key); setPage(1); }}>{l(key)} ({preview.rows.filter((row) => matches(row, key)).length})</button>)}</div>
          {shown.length === 0 && <p className="text-sm text-foreground-muted">{l("empty")}</p>}
          <ul className="divide-y divide-border">{shown.slice((page - 1) * rowLimit, page * rowLimit).map((row) => {
            const choice = decisions.get(row.row);
            const projected = planRows.get(row.row);
            const employee = choice?.skip ? null : (selected.targets?.[row.row] ?? projected?.employee ?? row.mapped ?? (choice?.employee_id === row.suggestion?.id ? row.suggestion : null));
            return <li key={row.row} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"><div className="min-w-0 space-y-1">
              <p className="break-words font-semibold">{row.name || l("invalid")} <span className="text-xs font-normal text-foreground-muted">{row.department} · {l("row")} {row.row}</span></p>
              <p><bdi>{timePair(row.clock_in, row.clock_out)}</bdi> · {row.issue ? l(row.issue) : choice?.employee_id ? l("approved") : employee ? l("saved") : l("unmatched")}</p>
              {employee && <p className="text-xs text-foreground-muted">{employeeLabel(employee)}</p>}
              {changeOutcomes.has(row.change) && <p>{l("before")} <bdi>{timePair(row.prior_in, row.prior_out)}</bdi> · {l(row.change)}</p>}
            </div>{!row.issue && <div className="flex flex-wrap gap-2"><Button variant="ghost" disabled={pending} onClick={() => setPick(row)}>{l(employee || choice?.employee_id ? "changeMapping" : "choose")}</Button>
              {choice?.employee_id && <Button variant="ghost" disabled={pending} onClick={() => {
                resetPlan(selected.id, [...selected.decisions.filter((item) => item.row !== row.row), { row: row.row, skip: true }]);
              }}>{l("clearSelection")}</Button>}</div>}</li>;
          })}</ul>
          <Pager page={{ current_page: page, last_page: Math.max(1, Math.ceil(shown.length / rowLimit)), total: shown.length }} setPage={setPage} l={l} />
          <Button loading={pending} disabled={selected.stale || (preview.groups.length > 0 && !selected.groupsConfirmed)} onClick={() => prepare(selected)}>{l("inspect")}</Button>
        </> : plan && selected && preview && <>
          <section className="space-y-2 rounded-lg border border-border p-3 text-sm">
            <p className="font-semibold"><bdi>{selected.date}</bdi> · {l(preview.same_file ? "duplicate" : "provisional")}</p>
            <p>{l("newCount")} {plan.rows.filter((row) => row.outcome === "new").length} · {l("unchanged")} {plan.rows.filter((row) => row.outcome === "unchanged").length} · {l("revisions")} {plan.rows.filter((row) => changeOutcomes.has(row.outcome)).length}</p>
            <p>{l("mapped")} {plan.mapped} · {l("unresolved")} {plan.unresolved} · {l("gap")} {plan.gap}</p>
          </section>
          <ul className="max-h-72 divide-y divide-border overflow-y-auto">{plan.rows.filter((row) => changeOutcomes.has(row.outcome) || !acceptedOutcomes.has(row.outcome)).map((row) => <li key={row.row} className="space-y-1 py-2 text-sm">
            <p className="font-semibold">{row.name} · {l(row.outcome)}</p>
            <p>{l("before")} <bdi>{timePair(row.prior_in, row.prior_out)}</bdi> · {l("after")} <bdi>{timePair(row.incoming_in, row.incoming_out)}</bdi></p>
            {(row.effective_in !== row.incoming_in || row.effective_out !== row.incoming_out) &&
              <p>{l("effective")} · <bdi>{timePair(row.effective_in, row.effective_out)}</bdi></p>}
            {(row.outcome === "conflict" || row.outcome === "revised" || row.outcome === "revised_retained") && <label className="flex items-center gap-2">
              <input type="checkbox" disabled={pending} checked={decisions.get(row.row)?.replace ?? false}
                onChange={(event) => {
                  const next = [...selected.decisions.filter((item) => item.row !== row.row), { ...decisions.get(row.row), row: row.row, replace: event.target.checked }];
                  setPendingDecisions(next);
                  void prepare(selected, next);
                }} />{l("acceptChange")}</label>}
            {["duplicate_employee", "unmapped"].includes(row.outcome) && <div className="flex flex-wrap gap-2">
              <Button variant="ghost" disabled={pending} onClick={() => setPick(preview.rows.find((item) => item.row === row.row) ?? null)}>{l("choose")}</Button>
              {row.outcome === "duplicate_employee" && <Button variant="ghost" disabled={pending}
                onClick={() => prepare(selected, [...selected.decisions.filter((item) => item.row !== row.row), { row: row.row, skip: true }])}>{l("leaveUnresolved")}</Button>}
            </div>}
          </li>)}</ul>
          {Boolean(plan.unresolved || plan.gap) && !preview.same_file && <div className="space-y-2 rounded-lg border border-border p-3 text-sm">
            <p>{l("partialHelp")}</p><label className="flex items-start gap-2"><input type="checkbox" disabled={pending} checked={selected.partial}
              onChange={(event) => update(selected.id, { partial: event.target.checked, requestKey: requestKey() })} />{l("partial")}</label></div>}
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" disabled={pending} onClick={() => setStage("reviewStep")}>{l("edit")}</Button>
            <Button loading={pending} disabled={!canApply} onClick={apply}>{l("apply")}</Button>
          </div>
        </>}
      </>}
    </div>
    {pick && selected && <EmployeePicker l={l} row={pick} date={selected.date}
      onClose={() => setPick(null)} onPick={(person) => {
        const next = [...selected.decisions.filter((item) => item.row !== pick.row), { row: pick.row, employee_id: person.id, manual: true }];
        update(selected.id, { targets: { ...selected.targets, [pick.row]: person } });
        if (stage === "confirm") void prepare(selected, next);
        else resetPlan(selected.id, next);
        setPick(null);
      }} />}
  </Modal>;
}

function EmployeePicker({ l, row, date, onClose, onPick }: { l: Label; row: PreviewRow; date: string; onClose: () => void; onPick: (person: Person) => void }) {
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const result = useAttendance<Page<Person>>("roster?" + new URLSearchParams({ q, date, page: String(page) }), version);
  return <Modal open dirty={false} title={l("choose") + " · " + row.name} onClose={onClose}>
    <input className={field + " w-full"} value={q} maxLength={100} aria-label={l("sourceName")} placeholder={l("sourceName")}
      onChange={(event) => { setQ(event.target.value); setPage(1); }} />
    {!q && row.candidates.length > 0 && <div className="mt-3 space-y-1"><p className="text-sm font-semibold">{l("found")}</p>
      {row.candidates.map((person) => <Button key={person.id} variant="ghost" className="w-full justify-start text-start" onClick={() => onPick(person)}>{employeeLabel(person)}</Button>)}</div>}
    {!result ? <p className="mt-3" role="status">{l("loading")}</p> : result.error ? <Failure code={result.error} l={l} retry={() => setVersion((n) => n + 1)} />
      : result.value && <div className="mt-3 space-y-1">
        {result.value.data.length === 0 && <p className="text-sm text-foreground-muted">{l("noMatch")}</p>}
        {result.value.data.map((person) => <Button key={person.id} variant="ghost" className="w-full justify-start text-start" onClick={() => onPick(person)}>{employeeLabel(person)}</Button>)}
        <Pager page={result.value} setPage={setPage} l={l} />
      </div>}
  </Modal>;
}
