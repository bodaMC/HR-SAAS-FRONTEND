"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { StructurePanel } from "@/components/projects/structure-panel";
import { ProjectEditDialog } from "@/components/projects/project-edit";
import { RowDialog, type RowMode } from "@/components/projects/row-dialogs";
import { AssignDialog } from "@/components/projects/assign-dialog";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { SelectField, TextAreaField, TextField } from "@/components/ui/form-controls";
import { useI18n } from "@/lib/i18n/client";
import { formatDate } from "@/lib/i18n/format";
import { pCall, pErrorKey, localName, transitionsFor, type Abilities, type ProjectBrief, type TeamRow } from "@/lib/projects/client";

export interface Detail extends ProjectBrief {
  description: string | null; notes?: string | null; client: string | null; project_type: string | null; location: string | null; abilities: Abilities;
  management: { main_manager: TeamRow | null; vacant: boolean; assignments: TeamRow[] }; counts: { subprojects: number; phases: number };
}
type Tab = "overview" | "management" | "team" | "structure" | "history";

export function ProjectDetail({ detail }: { detail: Detail }) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const ab = detail.abilities;
  const [tab, setTab] = useState<Tab>("overview");
  const [dialog, setDialog] = useState<null | { kind: "transition"; action: string } | { kind: "assign"; manager: boolean } | { kind: "remove" } | { kind: "end"; row: TeamRow } | { kind: "row"; row: TeamRow; mode: RowMode } | { kind: "edit" }>(null);
  const [reload, setReload] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  /* A saved change closes its dialog, refreshes the lists and says so. */
  const done = (msg?: string) => { setDialog(null); setNotice(msg ?? null); setReload((n) => n + 1); router.refresh(); };
  const doneWith = (msg: string) => () => done(msg);
  const tabs: Tab[] = ["overview", "management", ...(ab.view_team ? (["team", "structure"] as Tab[]) : ["structure" as Tab]), ...(ab.view_history ? (["history"] as Tab[]) : [])];
  return (
    <div data-testid="project-detail">
      <Link href="/projects" className="text-sm text-foreground-muted hover:underline">← {t("projects.title")}</Link>
      <div className="mb-4 mt-2 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-foreground">{localName(locale, detail.name, detail.name_ar)} <span className="text-sm font-normal text-foreground-muted" dir="ltr">{detail.code}</span></h1>
          <span data-testid="project-status" className="mt-1 inline-block rounded-full border border-border px-3 py-1 text-xs">{t(`projects.status.${detail.status ?? "legacy"}`)}</span>
        </div>
        <div className="flex flex-wrap gap-2">
          {ab.change_status && transitionsFor(detail.status).filter((a) => (a === "archive" || a === "unarchive" ? ab.archive : true)).map((a) => (
            <Button key={a} variant="ghost" data-testid={`transition-${a}`} onClick={() => setDialog({ kind: "transition", action: a })}>{t(`projects.transition.${a}`)}</Button>
          ))}
          {ab.edit && detail.status !== "archived" && <Button variant="ghost" data-testid="project-edit" onClick={() => setDialog({ kind: "edit" })}>{t("projects.edit.button")}</Button>}
          {ab.delete && <Button variant="ghost" data-testid="project-remove" onClick={() => setDialog({ kind: "remove" })}>{t("projects.remove.button")}</Button>}
        </div>
      </div>
      <div role="tablist" className="mb-4 flex flex-wrap gap-2 border-b border-border pb-2">
        {tabs.map((x) => <button key={x} role="tab" aria-selected={tab === x} data-testid={`tab-${x}`} onClick={() => setTab(x)} className={`rounded-lg px-3 py-1.5 text-sm ${tab === x ? "bg-brand-primary text-white" : "text-foreground hover:bg-surface-muted"}`}>{t(`projects.tabs.${x}`)}</button>)}
      </div>
      {notice && <p role="status" data-testid="project-notice" className="mb-3 rounded-lg border border-border bg-surface-muted p-3 text-sm">{t(notice)}</p>}
      {tab === "overview" && <Overview d={detail} />}
      {tab === "management" && <Management d={detail} onAdd={() => setDialog({ kind: "assign", manager: true })} onEnd={(row) => setDialog({ kind: "end", row })} onRow={(row, mode) => setDialog({ kind: "row", row, mode })} reloadKey={reload} />}
      {tab === "team" && <Team id={detail.id} ab={ab} reloadKey={reload} onAdd={() => setDialog({ kind: "assign", manager: false })} onEnd={(row) => setDialog({ kind: "end", row })} onRow={(row, mode) => setDialog({ kind: "row", row, mode })} />}
      {tab === "structure" && <StructurePanel id={detail.id} ab={ab} reloadKey={reload} onChanged={(m) => { setNotice(m ?? null); setReload((n) => n + 1); }} />}
      {tab === "history" && <History id={detail.id} reloadKey={reload} />}
      {dialog?.kind === "transition" && <TransitionDialog id={detail.id} action={dialog.action} onClose={() => setDialog(null)} onDone={doneWith("projects.notice.statusChanged")} />}
      {dialog?.kind === "assign" && <AssignDialog id={detail.id} manager={dialog.manager} ab={ab} projectStart={detail.start_date} onClose={() => setDialog(null)} onDone={doneWith("projects.notice.assigned")} />}
      {dialog?.kind === "edit" && <ProjectEditDialog d={detail} onClose={() => setDialog(null)} onDone={doneWith("projects.notice.edited")} />}
      {dialog?.kind === "row" && <RowDialog id={detail.id} row={dialog.row} mode={dialog.mode} onClose={() => setDialog(null)} onDone={doneWith("projects.notice.rowDone")} />}
      {dialog?.kind === "end" && <EndDialog id={detail.id} row={dialog.row} onClose={() => setDialog(null)} onDone={doneWith("projects.notice.ended")} />}
      {dialog?.kind === "remove" && <RemoveDialog id={detail.id} onClose={() => setDialog(null)} onDone={() => router.push("/projects")} />}
    </div>
  );
}

function useLoad<T>(path: string, reloadKey: number): { data: T | null; error: number | null } {
  const [s, setS] = useState<{ data: T | null; error: number | null }>({ data: null, error: null });
  useEffect(() => {
    let live = true;
    pCall("GET", path).then((r) => { if (live) setS(r.ok ? { data: ((r.data as { data?: T }).data ?? null) as T, error: null } : { data: null, error: r.status }); });
    return () => { live = false; };
  }, [path, reloadKey]);
  return s;
}

const Card = ({ children }: { children: React.ReactNode }) => <div className="rounded-xl border border-border bg-surface p-4">{children}</div>;

function Overview({ d }: { d: Detail }) {
  const { t, locale } = useI18n();
  const rows: [string, string | null][] = [["client", d.client], ["project_type", d.project_type], ["location", d.location], ["description", d.description], ["start_date", d.start_date ? formatDate(locale, d.start_date) : null], ["end_date", d.end_date ? formatDate(locale, d.end_date) : null], ["notes", d.notes ?? null], ["team_count", d.team_count !== undefined ? String(d.team_count) : null]];
  return <Card><dl className="grid gap-3 sm:grid-cols-2">{rows.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt className="text-xs text-foreground-muted">{t(`projects.fields.${k}`)}</dt><dd className="text-sm">{v}</dd></div>)}</dl></Card>;
}

function RowLine({ r, onEnd, onRow, canEnd }: { r: TeamRow; onEnd?: (r: TeamRow) => void; onRow?: (r: TeamRow, m: RowMode) => void; canEnd: boolean }) {
  const { t, locale } = useI18n();
  const state = r.state ?? (r.is_scheduled ? "scheduled" : r.is_current ? "current" : "ended");
  const scopeName = r.scope?.name ? `${localName(locale, r.scope.name, r.scope.name_ar ?? null)}${r.scope.parent_name ? ` (${r.scope.parent_name})` : ""}` : null;
  const live = r.status === "active" && (state === "current" || state === "scheduled");
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3" data-testid="team-row" data-state={state}>
      <div className="min-w-0">
        <p className="text-sm font-medium">{r.employee.name}{r.employee.department ? <span className="ms-2 text-xs text-foreground-muted">{r.employee.department}</span> : null}</p>
        <p className="text-xs text-foreground-muted">{t(`projects.role.${r.role.class}`)} · {localName(locale, r.role.name, r.role.name_ar)} · {t(`projects.scope.${r.scope_type}`)}{scopeName ? `: ${scopeName}` : ""} · {formatDate(locale, r.starts_on)}{r.ends_on ? ` → ${formatDate(locale, r.ends_on)}` : ""}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span data-testid="row-state" className="rounded-full border border-border px-2 py-0.5 text-xs">{t(`projects.state.${state}`)}</span>
        {r.inherited !== undefined && <span className="text-xs text-foreground-muted">{r.inherited ? t("projects.inherited") : t("projects.direct")}</span>}
        {canEnd && live && !r.inherited && onEnd && <Button variant="ghost" className="h-9 px-3" onClick={() => onEnd(r)}>{t("projects.team.end")}</Button>}
        {canEnd && live && !r.inherited && onRow && <>
          <Button variant="ghost" className="h-9 px-3" data-testid="row-correct" onClick={() => onRow(r, "correct")}>{t("projects.row.correct")}</Button>
          <Button variant="ghost" className="h-9 px-3" data-testid="row-replace" onClick={() => onRow(r, "replace")}>{t("projects.row.replace")}</Button>
          <Button variant="ghost" className="h-9 px-3" data-testid="row-void" onClick={() => onRow(r, "void")}>{t("projects.row.void")}</Button>
        </>}
      </div>
    </li>
  );
}

function Management({ d, onAdd, onEnd, onRow, reloadKey }: { d: Detail; onAdd: () => void; onEnd: (r: TeamRow) => void; onRow: (r: TeamRow, m: RowMode) => void; reloadKey: number }) {
  const { t } = useI18n();
  const { data } = useLoad<Detail["management"]>(`/${d.id}/management`, reloadKey);
  const m = data ?? d.management;
  return (
    <div className="grid gap-3">
      {m.vacant && <p data-testid="manager-vacant" className="rounded-xl border border-border bg-surface p-3 text-sm text-foreground-muted">{t("projects.mgmt.vacantNote")}</p>}
      <ul className="grid gap-2">{m.assignments.map((r) => <RowLine key={r.id} r={r} canEnd={d.abilities.manage_managers} onEnd={onEnd} onRow={onRow} />)}</ul>
      {d.abilities.manage_managers && <div><Button data-testid="manager-add" onClick={onAdd}>{m.vacant ? t("projects.mgmt.setMain") : t("projects.mgmt.addManager")}</Button></div>}
    </div>
  );
}

function Team({ id, ab, reloadKey, onAdd, onEnd, onRow }: { id: number; ab: Abilities; reloadKey: number; onAdd: () => void; onEnd: (r: TeamRow) => void; onRow: (r: TeamRow, m: RowMode) => void }) {
  const { t } = useI18n();
  const [show, setShow] = useState("current");
  const [q, setQ] = useState("");
  const { data, error } = useLoad<TeamRow[]>(`/${id}/team?show=${show}${q ? `&q=${encodeURIComponent(q)}` : ""}`, reloadKey);
  const rows = ((data as unknown) ?? []) as TeamRow[];
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1"><TextField id="team-q" label={t("projects.team.search")} value={q} onChange={setQ} maxLength={100} /></div>
        <div className="w-48"><SelectField id="team-show" label={t("projects.team.show")} value={show} onChange={setShow} options={[{ value: "current", label: t("projects.team.current") }, { value: "scheduled", label: t("projects.team.scheduledOnly") }, { value: "all", label: t("projects.team.all") }]} /></div>
        {ab.manage_members && <Button data-testid="team-add" onClick={onAdd}>{t("projects.team.add")}</Button>}
      </div>
      {error ? <Alert message={t("projects.errors.generic")} /> : rows.length === 0 ? <p className="text-sm text-foreground-muted">{t("projects.team.empty")}</p> : <ul className="grid gap-2">{rows.map((r) => <RowLine key={r.id} r={r} canEnd={ab.manage_members} onEnd={onEnd} onRow={onRow} />)}</ul>}
    </div>
  );
}

interface Hist { transitions: { id: number; action: string; from_status: string | null; to_status: string; effective_on: string; reason: string | null }[]; assignments: TeamRow[] }
function History({ id, reloadKey }: { id: number; reloadKey: number }) {
  const { t, locale } = useI18n();
  const { data, error } = useLoad<Hist>(`/${id}/history`, reloadKey);
  if (error === 403) return <p className="text-sm text-foreground-muted">{t("projects.history.forbidden")}</p>;
  if (!data) return null;
  return (
    <div className="grid gap-4">
      <Card><h3 className="mb-2 text-sm font-semibold">{t("projects.history.transitions")}</h3>{data.transitions.length === 0 ? <p className="text-sm text-foreground-muted">{t("projects.history.empty")}</p> : <ul className="grid gap-1 text-sm">{data.transitions.map((x) => <li key={x.id}>{formatDate(locale, x.effective_on)} · {x.from_status ? t(`projects.status.${x.from_status}`) : "-"} → {t(`projects.status.${x.to_status}`)}{x.reason ? ` · ${x.reason}` : ""}</li>)}</ul>}</Card>
      <Card><h3 className="mb-2 text-sm font-semibold">{t("projects.history.assignments")}</h3><ul className="grid gap-2">{data.assignments.map((r) => <RowLine key={r.id} r={r} canEnd={false} />)}</ul></Card>
    </div>
  );
}

interface Plan { version: string; to_status: string; ending_assignment_ids: number[]; cancelling_assignment_ids: number[]; children_decision_required?: boolean; open_children?: { subprojects?: number[]; phases?: number[] } | never[]; restorable?: number[]; ineligible?: number[] }
function TransitionDialog({ id, action, onClose, onDone }: { id: number; action: string; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const [plan, setPlan] = useState<Plan | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");
  const [dec, setDec] = useState("");
  const [restore, setRestore] = useState<number[]>([]);
  const [names, setNames] = useState<Record<number, string>>({});
  useEffect(() => {
    if (action !== "reopen") return;
    let live = true;
    pCall("GET", `/${id}/history`).then((r) => { if (live && r.ok) setNames(Object.fromEntries(((r.data as { data?: { assignments?: TeamRow[] } }).data?.assignments ?? []).map((a) => [a.id, `${a.employee.name} · ${a.role.name}`]))); });
    return () => { live = false; };
  }, [id, action]);
  const load = useCallback(() => pCall("POST", `/${id}/transitions/preview`, { action }).then((r) => {
    if (!r.ok) { setErr(pErrorKey(r)); return; }
    setPlan((r.data as { data: Plan }).data);
  }), [id, action]);
  useEffect(() => { let live = true; void load().then(() => { if (!live) return; }); return () => { live = false; }; }, [load]);
  const oc = (plan?.open_children ?? {}) as { subprojects?: number[]; phases?: number[] };
  const kids = (oc.subprojects?.length ?? 0) + (oc.phases?.length ?? 0);
  const confirm = async () => {
    if (!plan) return;
    setBusy(true); setErr(null);
    const r = await pCall("POST", `/${id}/transitions/confirm`, { action, version: plan.version, confirm: true, ...(reason.trim() ? { reason } : {}), ...(plan.children_decision_required ? { children_decision: dec } : {}), ...(action === "reopen" ? { restore_assignment_ids: restore } : {}) });
    setBusy(false);
    if (r.ok) { onDone(); return; }
    if (r.code === "preview_stale") { setPlan(null); setErr("projects.transition.stale"); void load(); return; }
    setErr(pErrorKey(r));
  };
  return (
    <Modal open title={t("projects.transition.title", { action: t(`projects.transition.${action}`) })} onClose={onClose} pending={busy}
      footer={<><Button variant="ghost" data-modal-cancel onClick={onClose}>{t("projects.transition.cancelBtn")}</Button><Button loading={busy} disabled={!plan || (!!plan.children_decision_required && !dec)} onClick={confirm} data-testid="transition-confirm">{t("projects.transition.confirm")}</Button></>}>
      <div className="grid gap-3">
        {err && <Alert message={t(err)} />}
        {plan && (<>
          {plan.ending_assignment_ids.length > 0 && <p className="text-sm">{t("projects.transition.willEnd", { n: plan.ending_assignment_ids.length })}</p>}
          {plan.cancelling_assignment_ids.length > 0 && <p className="text-sm">{t("projects.transition.willCancel", { n: plan.cancelling_assignment_ids.length })}</p>}
          {plan.children_decision_required && (<>
            <p className="text-sm">{t("projects.transition.children", { n: kids })}</p>
            <SelectField id="tr-dec" label={t("projects.transition.childrenDecision")} value={dec} onChange={setDec} required options={[{ value: "", label: "-" }, { value: "complete", label: t("projects.transition.childComplete") }, { value: "cancel", label: t("projects.transition.childCancel") }]} />
          </>)}
          {action === "reopen" && (<>
            <p className="text-sm">{(plan.restorable?.length ?? 0) > 0 ? t("projects.transition.restore") : t("projects.transition.restoreNone")}</p>
            {(plan.restorable ?? []).map((rid) => <label key={rid} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={restore.includes(rid)} onChange={(e) => setRestore((s) => e.target.checked ? [...s, rid] : s.filter((x) => x !== rid))} />{names[rid] ?? `#${rid}`}</label>)}
            {(plan.ineligible?.length ?? 0) > 0 && <p className="text-xs text-foreground-muted">{t("projects.transition.ineligible", { n: plan.ineligible?.length ?? 0 })}</p>}
          </>)}
          <TextAreaField id="tr-reason" label={t("projects.transition.reason")} value={reason} onChange={setReason} maxLength={500} />
        </>)}
      </div>
    </Modal>
  );
}

export function EndDialog({ id, row, onClose, onDone }: { id: number; row: TeamRow; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const [date, setDate] = useState(""); const [reason, setReason] = useState(""); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    const r = await pCall("POST", `/${id}/assignments/${row.id}/end`, { ...(date ? { ends_on: date } : {}), ...(reason.trim() ? { reason } : {}) });
    setBusy(false);
    if (r.ok) onDone(); else setErr(pErrorKey(r));
  };
  return (
    <Modal open title={t("projects.end.title")} onClose={onClose} pending={busy}
      footer={<><Button variant="ghost" data-modal-cancel onClick={onClose}>{t("projects.cancelBtn")}</Button><Button loading={busy} onClick={go} data-testid="end-submit">{t("projects.end.submit")}</Button></>}>
      <div className="grid gap-3">
        {err && <Alert message={t(err)} />}
        <p className="text-sm">{row.employee.name}</p>
        <TextField id="en-date" type="date" label={t("projects.end.date")} value={date} onChange={setDate} />
        <TextAreaField id="en-reason" label={t("projects.transition.reason")} value={reason} onChange={setReason} maxLength={500} />
      </div>
    </Modal>
  );
}

function RemoveDialog({ id, onClose, onDone }: { id: number; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const [pv, setPv] = useState<{ deletable: boolean; version: string; blockers?: string[] } | null>(null); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  useEffect(() => { pCall("POST", `/${id}/removal/preview`, {}).then((r) => { if (r.ok) setPv((r.data as { data: { deletable: boolean; version: string; blockers?: string[] } }).data); else setErr(pErrorKey(r)); }); }, [id]);
  const go = async () => {
    if (!pv) return;
    setBusy(true);
    const r = await pCall("POST", `/${id}/removal/confirm`, { confirm: true, version: pv.version });
    setBusy(false);
    if (r.ok) onDone(); else { setErr(pErrorKey(r)); if (r.code === "project_not_deletable" && r.blockers?.length) setPv({ deletable: false, version: pv.version, blockers: r.blockers }); }
  };
  return (
    <Modal open title={t("projects.remove.title")} onClose={onClose} pending={busy}
      footer={<><Button variant="ghost" data-modal-cancel onClick={onClose}>{t("projects.cancelBtn")}</Button><Button loading={busy} disabled={!pv?.deletable} onClick={go} data-testid="remove-confirm">{t("projects.remove.confirm")}</Button></>}>
      <div className="grid gap-3">{err && <Alert message={t(err)} />}{pv && !pv.deletable && <div data-testid="remove-blockers"><p className="text-sm">{t("projects.remove.blocked")}</p><ul className="mt-1 list-disc ps-5 text-sm">{(pv.blockers ?? []).map((b) => <li key={b}>{t(`projects.blockers.${["not_draft", "has_assignments", "has_history", "has_leave_requests", "has_legacy_assignments"].includes(b) ? b : "generic"}`)}</li>)}</ul></div>}{pv?.deletable && <p className="text-sm">{t("projects.remove.note")}</p>}</div>
    </Modal>
  );
}
