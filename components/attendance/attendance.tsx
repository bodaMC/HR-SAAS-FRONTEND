"use client";

import { Fragment, useState, type ReactNode } from "react";
import { CalendarClock, Pencil, Upload } from "lucide-react";
import { useI18n } from "@/lib/i18n/client";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { attendanceCopy, type Label } from "./copy";
import { timePair, useAttendance, type Batch, type Daily, type DayStatus, type Detail, type Mapping, type Page, type Punch, type Day } from "./attendance-data";
import { ImportWizard } from "./import-wizard";
import { CorrectionHistoryRows, InlinePunch, ReviewCorrection, type CorrectionDraft, type ReportAction } from "./corrections";

const statuses: DayStatus[] = ["complete", "missing", "gap", "review"];
export const field = "min-h-10 min-w-0 rounded-lg border border-border bg-surface px-3 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-brand-accent";
const panel = "rounded-xl border border-border bg-surface";
const cell = "px-4 py-2.5 align-middle";

function shiftDay(day: string, shift: number) {
  const date = new Date(day + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + shift);
  return date.toISOString().slice(0, 10);
}

export function stamp(value: string, timeZone: string, locale: string) {
  const timestamp = value.trim().replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00");
  const parsed = new Date(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(timestamp) ? timestamp : timestamp + "Z");
  if (Number.isNaN(parsed.valueOf())) return "—";
  try {
    return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone }).format(parsed);
  } catch {
    return parsed.toLocaleString(locale);
  }
}

export function Grid({ headers, children }: { headers: string[]; children: ReactNode }) {
  return <div className="overflow-x-auto"><table className="w-full text-start text-sm">
    <thead className="bg-surface-muted text-foreground-muted"><tr>{headers.map((header) => <th key={header} scope="col" className={cell + " whitespace-nowrap text-start font-medium"}>{header}</th>)}</tr></thead>
    <tbody className="divide-y divide-border">{children}</tbody>
  </table></div>;
}

export function Pager({ page, setPage, l }: { page: Pick<Page<unknown>, "current_page" | "last_page" | "total">; setPage: (n: number) => void; l: Label }) {
  if (page.last_page <= 1) return null;
  return <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-3 py-2 text-sm">
    <span className="tabular-nums">{page.current_page} / {page.last_page}</span>
    <Button variant="ghost" disabled={page.current_page <= 1} onClick={() => setPage(page.current_page - 1)}>{l("previous")}</Button>
    <Button variant="ghost" disabled={page.current_page >= page.last_page} onClick={() => setPage(page.current_page + 1)}>{l("next")}</Button>
  </div>;
}

export function Failure({ code, retry, l }: { code: string; retry?: () => void; l: Label }) {
  return <div className="space-y-2"><Alert message={l(code)} />{retry && <Button variant="ghost" onClick={retry}>{l("retry")}</Button>}</div>;
}

export function Attendance({ manage }: { manage: boolean }) {
  const { locale } = useI18n();
  const l = attendanceCopy(locale);
  const [tab, setTab] = useState<"daily" | "imports">("daily");
  const [date, setDate] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<DayStatus | "">("");
  const [department, setDepartment] = useState("");
  const [page, setPage] = useState(1);
  const [historyPage, setHistoryPage] = useState(1);
  const [version, setVersion] = useState(0);
  const [wizard, setWizard] = useState(false);
  const [detail, setDetail] = useState<{ path: string; title: string; row?: number } | null>(null);
  const [editing, setEditing] = useState<{ employee: number; punch: Punch } | null>(null);
  const [mapping, setMapping] = useState(false);
  const [notice, setNotice] = useState("");
  const [clock, setClock] = useState<Daily | null>(null);
  const params = new URLSearchParams({ page: String(page), ...(date && { date }), ...(query && { q: query }), ...(status && { status }), ...(department && { department_id: department }) });
  const daily = useAttendance<Daily>("daily?" + params.toString(), version);
  if (daily?.value && daily.value !== clock) setClock(daily.value);
  const imports = useAttendance<Page<Batch>>(tab === "imports" ? "imports?page=" + historyPage : null, version);
  const visibleDate = date || clock?.date || "";
  const dailyData = daily?.value ?? (clock?.date === visibleDate ? clock : null);
  const timezone = clock?.timezone ?? "UTC";
  const refresh = () => setVersion((n) => n + 1);
  const changeDate = (value: string) => { setEditing(null); setDate(value); setPage(1); };
  const chooseStatus = (value: DayStatus | "") => { setStatus(value); setPage(1); };

  const viewDay = (employee: number, targetDate: string, title: string) => setDetail({ path: "days/" + employee + "?date=" + targetDate, title });
  function editCell(row: Day, punch: Punch) {
    const manual = punch === "clock_in" ? row.manual_in : row.manual_out;
    const name = l(punch === "clock_in" ? "clockIn" : "clockOut");
    return <td className={cell}>{manage ? <button type="button" aria-label={l("editPunch") + " " + name + " · " + row.name}
      aria-expanded={editing?.employee === row.id && editing.punch === punch}
      className="inline-flex items-center gap-1.5 rounded-md px-2 py-2 hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-brand-accent"
      onClick={() => setEditing({ employee: row.id, punch })}><bdi>{row[punch] ?? "—"}</bdi><Pencil aria-hidden size={13} className="text-foreground-muted" /></button>
      : <bdi>{row[punch] ?? "—"}</bdi>}
      {manual && <span className="block text-xs text-foreground-muted">{l("manualPunch")}</span>}</td>;
  }

  return <div className="mx-auto max-w-6xl min-w-0 space-y-4 text-foreground">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="flex items-center gap-2 text-xl font-bold"><CalendarClock aria-hidden size={22} />{l("title")}</h1>
      {manage && clock && <Button onClick={() => setWizard(true)}><Upload aria-hidden size={17} />{l("import")}</Button>}
    </header>
    <nav aria-label={l("title")} className="flex gap-2 border-b border-border">
      {(["daily", "imports"] as const).map((key) => <button key={key} type="button" aria-current={key === tab ? "page" : undefined}
        className={"border-b-2 px-4 py-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-brand-accent " + (key === tab ? "border-brand-accent" : "border-transparent text-foreground-muted")}
        onClick={() => setTab(key)}>{l(key)}</button>)}
    </nav>
    {notice && <p className="rounded-lg border border-border bg-surface px-4 py-3 text-sm font-semibold" role="status">{l(notice)}</p>}
    {tab === "daily" ? <>
      <div className={panel + " flex flex-wrap items-end justify-between gap-3 p-4"}>
        <div className="flex flex-wrap items-end gap-2">
          <Button variant="ghost" disabled={!visibleDate} onClick={() => changeDate(shiftDay(visibleDate, -1))}>{l("previous")}</Button>
          <label className="grid gap-1 text-sm">{l("date")}<input type="date" value={visibleDate} onChange={(event) => changeDate(event.target.value)} className={field} /></label>
          <Button variant="ghost" disabled={!visibleDate} onClick={() => changeDate(shiftDay(visibleDate, 1))}>{l("next")}</Button>
          <Button variant="ghost" disabled={!clock} onClick={() => changeDate(clock?.today ?? "")}>{l("today")}</Button>
        </div>
        {daily?.value?.last && <div className="text-sm"><p className="font-semibold">{l(daily.value.last.unresolved_count || daily.value.counts.review || daily.value.counts.gap ? "attention" : "provisional")}</p>
          <p className="text-foreground-muted">{l("last")} · {stamp(daily.value.last.created_at, timezone, locale)}</p></div>}
      </div>
      {daily?.error && <Failure l={l} code={daily.error} retry={refresh} />}
      {!daily && !dailyData && <p role="status" className={panel + " p-8 text-foreground-muted"}>{l("loading")}</p>}
      {dailyData && !dailyData.last && <div className={panel + " space-y-2 px-5 py-5 text-center"}><h2 className="font-semibold">{l("noReport")}</h2><p className="text-sm text-foreground-muted">{l("reportHelp")}</p></div>}
      {dailyData && <>
            <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
              {statuses.map((key) => <button key={key} type="button" aria-pressed={status === key} onClick={() => chooseStatus(status === key ? "" : key)}
                className={panel + " p-3 text-start focus-visible:outline-2 focus-visible:outline-brand-accent " + (status === key ? "ring-2 ring-brand-accent" : "hover:bg-surface-muted")}>
                <span className="block text-lg font-bold tabular-nums">{dailyData.counts[key] ?? 0}</span><span className="text-sm text-foreground-muted">{l(key)}</span>
              </button>)}
            </div>
            <div className={panel}>
              <div className="flex flex-wrap gap-2 p-3">
                <input className={field + " flex-1 basis-full sm:basis-auto"} aria-label={l("search")} placeholder={l("search")} value={query} maxLength={100} onChange={(event) => { setQuery(event.target.value); setPage(1); }} />
                <select className={field} aria-label={l("department")} value={department} onChange={(event) => { setDepartment(event.target.value); setPage(1); }}>
                  <option value="">{l("allDepartments")}</option>{dailyData.departments.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
                <select className={field} aria-label={l("status")} value={status} onChange={(event) => chooseStatus(event.target.value as DayStatus | "")}>
                  <option value="">{l("all")}</option>{statuses.map((key) => <option key={key} value={key}>{l(key)}</option>)}
                </select>
              </div>
              {!daily?.value ? <p role="status" className="px-4 pb-3 text-sm text-foreground-muted">{daily?.error ? l("unavailable") : l("loading")}</p> : dailyData.rows.data.length === 0 ? <p className="p-5 text-sm text-foreground-muted">{l("empty")}</p> :
                <Grid headers={[l("employee"), l("clockIn"), l("clockOut"), l("status"), l("details")]}>
                  {dailyData.rows.data.map((row) => <Fragment key={row.id}><tr>
                    <td className={cell}><strong className="block">{row.name}</strong><span className="text-xs text-foreground-muted">{[row.code, row.department].filter(Boolean).join(" · ")}</span></td>
                    {editCell(row, "clock_in")}{editCell(row, "clock_out")}<td className={cell}>{l(row.status)}</td>
                    <td className={cell}><Button variant="ghost" onClick={() => viewDay(row.id, visibleDate, row.name)}>{l(row.status === "review" && manage ? "reviewStep" : "details")}</Button></td>
                  </tr>
                    {manage && editing?.employee === row.id && <tr><td className={cell} colSpan={5}>
                      <InlinePunch key={editing.punch} day={row} date={visibleDate} punch={editing.punch} state={dailyData.state} l={l}
                        dismiss={() => setEditing(null)} saved={() => { setEditing(null); setNotice("correctionSaved"); refresh(); }} />
                    </td></tr>}
                  </Fragment>)}
                </Grid>}
              {daily?.value && <Pager page={dailyData.rows} setPage={setPage} l={l} />}
            </div>
          </>}
    </> : <section className={panel}>
      <div className="flex flex-wrap items-center justify-between gap-2 p-4"><h2 className="font-semibold">{l("imports")}</h2>
        {manage && <Button variant="ghost" onClick={() => setMapping(true)}>{l("mappings")}</Button>}</div>
      {!imports ? <p role="status" className="px-4 pb-4">{l("loading")}</p> : imports.error ? <div className="p-4"><Failure l={l} code={imports.error} retry={refresh} /></div> :
        imports.value && <>
          {imports.value.data.length === 0 ? <p className="px-4 pb-4 text-sm text-foreground-muted">{l("empty")}</p> :
            <Grid headers={[l("date"), l("imported"), l("actor"), l("source"), l("rows"), l("mapped"), l("unresolved"), l("status"), l("details")]}>
              {imports.value.data.map((batch) => <tr key={batch.id}>
                <td className={cell}><bdi className="whitespace-nowrap">{batch.effective_date}</bdi></td><td className={cell}>{stamp(batch.created_at, timezone, locale)}</td><td className={cell}>{batch.actor}</td>
                <td className={cell}>{l(batch.format)}</td><td className={cell}>{batch.row_count}</td><td className={cell}>{batch.mapped_count}</td><td className={cell}>{batch.remaining_unresolved_count}</td>
                <td className={cell}>{l(!batch.active ? "reportReversed" : batch.remaining_unresolved_count || batch.coverage_gap ? "attention" : "provisional")}</td>
                <td className={cell}><Button variant="ghost" onClick={() => setDetail({ path: "imports/" + batch.id + "?", title: l("revision") + " " + batch.revision })}>{l("details")}</Button></td>
              </tr>)}
            </Grid>}
          <Pager page={imports.value} setPage={setHistoryPage} l={l} />
        </>}
    </section>}
    {wizard && clock && <ImportWizard l={l} today={visibleDate || clock.today} maxDate={clock.today} timezone={timezone}
      onClose={() => setWizard(false)} onApplied={(message) => { setNotice(message); refresh(); }} />}
    {detail && <Details key={detail.path + (detail.row ?? "")} {...detail} l={l} manage={manage} timezone={timezone} locale={locale}
      onClose={() => setDetail(null)} viewDay={viewDay} onSaved={() => { refresh(); setNotice("correctionSaved"); }} />}
    {mapping && <Mappings l={l} onClose={() => setMapping(false)} choose={(report, row) => {
      setMapping(false);
      setDetail({ path: "imports/" + report + "?", title: l("mappings"), row });
    }} />}
  </div>;
}

function Details({ path, title, row, l, manage, timezone, locale, onClose, viewDay, onSaved }: {
  path: string; title: string; row?: number; l: Label; manage: boolean; timezone: string; locale: string; onClose: () => void;
  viewDay: (employee: number, date: string, name: string) => void; onSaved: () => void;
}) {
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const [draft, setDraft] = useState<CorrectionDraft | null>(null);
  const [repair, setRepair] = useState<Punch | null>(null);
  const response = useAttendance<Detail>(path + (path.endsWith("?") ? "" : "&") + "page=" + page, version);
  const data = response?.value;
  const summary = data?.summary;
  const selectReport = (action: ReportAction, sourceRow?: number) => {
    if (summary) setDraft({ action, report: summary, row: sourceRow });
  };
  const saved = () => { setDraft(null); setVersion((n) => n + 1); onSaved(); };
  const date = data?.date ?? "";
  const employee = data?.employee;

  return <Modal open side dirty={false} title={title} onClose={onClose}>
    {!response ? <p role="status">{l("loading")}</p> : response.error ? <Failure l={l} code={response.error} retry={() => setVersion((n) => n + 1)} /> : data && <div className="space-y-4">
      {summary && <p className="text-sm"><bdi>{summary.effective_date}</bdi> · {l(summary.format)}
        {summary.attendance_date !== summary.effective_date && <span> · {l("originalDate")} <bdi>{summary.attendance_date}</bdi></span>}</p>}
      {manage && summary?.active && <details className="rounded-lg border border-border p-3">
        <summary className="font-semibold">{l("reportActions")}</summary>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button variant="ghost" onClick={() => setDraft(null)}>{l("details")}</Button>
          {(["move", "replace", "reverse"] as const).map((action) => <Button variant="ghost" key={action} onClick={() => selectReport(action)}>{l(action)}</Button>)}
          {row && (["prospective", "historical"] as const).map((action) => <Button variant="ghost" key={action} onClick={() => selectReport(action, row)}>{l(action)}</Button>)}
          <a href="#attendance-mapping-review" className="self-center rounded-lg px-2 py-1 underline">{l("mappingReview")}</a>
        </div>
      </details>}
      {draft && <ReviewCorrection key={JSON.stringify(draft)} draft={draft} l={l} saved={saved} dismiss={() => setDraft(null)} />}
      {data.effective && <p className="font-semibold">{l("effective")} · <bdi>{timePair(data.effective.clock_in, data.effective.clock_out)}</bdi></p>}
      {employee && data.proposals?.map((proposal) => <section key={proposal.id} className="space-y-2 rounded-lg border border-border p-3 text-sm">
        <h3 className="font-semibold">{l("pendingProposal")} · {l("revision")} {proposal.revision} · <bdi>{date}</bdi></h3>
        <p>{l("proposedPair")} · <bdi className="font-semibold">
          <span className={proposal.clock_in && proposal.clock_in !== data.effective?.clock_in ? "underline" : ""}>{proposal.clock_in ?? "—"}</span>
          {" / "}<span className={proposal.clock_out && proposal.clock_out !== data.effective?.clock_out ? "underline" : ""}>{proposal.clock_out ?? "—"}</span>
        </bdi></p>
        {proposal.equivalent > 1 && <p>{l("equivalentProposals")} · {proposal.equivalent}</p>}
        {manage && <div className="flex flex-wrap gap-2">{(["approve", "reject"] as const).filter((action) => action === "reject" || proposal.outcome !== "reversed_combination").map((action) =>
          <Button variant={action === "reject" ? "ghost" : "primary"} key={action}
            onClick={() => setDraft({ action, employee: employee.id, date, proposal: proposal.id })}>{l(action)}</Button>)}
          {proposal.outcome === "reversed_combination" && (["clock_in", "clock_out"] as const).map((punch) =>
            <Button variant="ghost" key={punch} onClick={() => setRepair(punch)}>{l("editPunch")} {l(punch === "clock_in" ? "clockIn" : "clockOut")}</Button>)}
        </div>}
      </section>)}
      {employee && repair && data.state && <InlinePunch key={repair} day={{ ...employee, clock_in: data.effective?.clock_in ?? null,
        clock_out: data.effective?.clock_out ?? null, status: "review", manual_in: false, manual_out: false }}
        date={date} punch={repair} state={data.state} l={l} dismiss={() => setRepair(null)} saved={() => { setRepair(null); saved(); }} />}
      {employee && <CorrectionHistoryRows rows={data.corrections ?? []} employee={employee.id} date={date} l={l} manage={manage}
        timezone={timezone} locale={locale} select={setDraft} />}
      {summary && manage && summary.active && <section id="attendance-mapping-review" className="space-y-2 text-sm">
        <h3 className="font-semibold">{l("mappingReview")}</h3>
        {data.rows.data.map((source) => <div key={source.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
          <p>{source.name || l("invalid")} · {l("row")} {source.row} · <bdi>{timePair(source.clock_in, source.clock_out)}</bdi> · {l(source.disposition)}</p>
          <div className="flex flex-wrap gap-2">
            {source.employee_id && ["conflict", "manual_conflict", "omitted_value", "reversed_combination"].includes(source.disposition) &&
              <Button variant="ghost" onClick={() => viewDay(source.employee_id!, date, source.name)}>{l("reviewStep")}</Button>}
            <Button variant="ghost" onClick={() => selectReport("prospective", source.row)}>{l("prospective")}</Button>
            {source.employee_id && <Button variant="ghost" onClick={() => selectReport("withdraw", source.row)}>{l("withdraw")}</Button>}
            {["invalid_time", "reversed_time"].includes(source.outcome)
              ? <Button variant="ghost" onClick={() => selectReport("repair", source.row)}>{l("repair")}</Button>
              : <Button variant="ghost" onClick={() => selectReport(source.employee_id ? "historical" : "recover", source.row)}>
                {l(source.employee_id ? "historical" : "recover")}</Button>}
          </div>
        </div>)}
        <Pager page={data.rows} setPage={setPage} l={l} />
      </section>}
      {Boolean(data.groups?.length) && <details className="text-sm"><summary>{l("groups")} ({data.groups?.length})</summary><ul className="mt-1 space-y-1">{data.groups?.map((group) => <li key={group.row}>
        {group.name} {manage && summary?.active && <Button variant="ghost" onClick={() => selectReport("recover", group.row)}>{l("recover")}</Button>}
      </li>)}</ul></details>}
      <details className="text-sm"><summary>{l("evidence")}</summary>
        <ul className="divide-y divide-border" aria-label={l("evidence")}>{data.rows.data.map((source) => <li key={source.id} className="space-y-1 py-2">
          <p className="font-semibold">{source.name || l("invalid")} <span className="text-foreground-muted">{source.department}</span></p>
          <p>{l("revision")} {source.revision} · {l("row")} {source.row} · {l(source.outcome)}{source.mapping_version ? " · " + l("version") + " " + source.mapping_version : ""}</p>
          <p>{l("raw")} · <bdi>{timePair(source.raw_in, source.raw_out)}</bdi></p>
        </li>)}</ul>
        <Pager page={data.rows} setPage={setPage} l={l} />
      </details>
    </div>}
  </Modal>;
}

function Mappings({ l, onClose, choose }: { l: Label; onClose: () => void; choose: (report: number, row: number) => void }) {
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const result = useAttendance<Page<Mapping>>("mappings?" + new URLSearchParams({ q, page: String(page) }), version);
  return <Modal open side dirty={false} title={l("mappings")} onClose={onClose}>
    <p className="mb-3 text-sm text-foreground-muted">{l("mapHelp")}</p>
    <input className={field + " w-full"} aria-label={l("search")} placeholder={l("search")} value={q} maxLength={100} onChange={(event) => { setQ(event.target.value); setPage(1); }} />
    {!result ? <p role="status" className="py-3">{l("loading")}</p> : result.error ? <Failure l={l} code={result.error} retry={() => setVersion((n) => n + 1)} /> : result.value && <>
      {result.value.data.length === 0 && <p className="py-3 text-sm">{l("empty")}</p>}
      <ul className="divide-y divide-border">{result.value.data.map((row) => <li className="py-2 text-sm" key={row.name + "/" + row.department}>
        <strong>{row.name}</strong> {row.department}<br />{row.first_name} {row.last_name} · {row.employee_number} · {l("version")} {row.version}
        {row.import_id && row.source_row && <div><Button variant="ghost" onClick={() => choose(row.import_id!, row.source_row!)}>{l("mappingReview")}</Button></div>}
      </li>)}</ul>
      <Pager page={result.value} setPage={setPage} l={l} />
    </>}
  </Modal>;
}
