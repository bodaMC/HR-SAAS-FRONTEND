"use client";

/**
 * Organizational Positions administration (Hybrid Editor, structured half). Same backend and same confirmation rules as the chart.
 * Controls render only when the matching organization.* permission is held; Laravel enforces every call regardless.
 */
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { CheckboxField, SelectField, TextAreaField, TextField } from "@/components/ui/form-controls";
import { useI18n } from "@/lib/i18n/client";
import { formatDate } from "@/lib/i18n/format";
import { descendantIds } from "@/lib/org/layout";
import { orgCall, orgErrorKey, ORG_ERROR_CODES, reasonValid, REASON_MAX } from "@/lib/org/client";
import { positionLabel, type OrgAssignmentRow, type OrgChart, type OrgPerson, type OrgPositionRow } from "@/lib/org/types";
import { ReparentDialog, type ReparentRequest } from "./reparent-dialog";
import { PersonChip } from "./person-chip";
import { RemovePosition } from "./remove-position";
import { ConflictPanel, OccupancySummary, PrimaryHint, parseConflict, toAssignmentRow, type ConflictInfo, type ConflictItem } from "./assignment-conflict";

export interface ManagerPerms { positions: boolean; assignments: boolean; reporting: boolean; history: boolean }
interface Props { rows: OrgPositionRow[]; meta: { total: number; last_page: number; current_page: number }; chart: OrgChart; perms: ManagerPerms; focusId: number | null }

type Dialog =
  | { kind: "create" } | { kind: "edit"; row: OrgPositionRow } | { kind: "assign"; row: OrgPositionRow } | { kind: "archive"; row: OrgPositionRow }
  | { kind: "restore"; row: OrgPositionRow } | { kind: "delete"; row: OrgPositionRow } | { kind: "reparent"; row: OrgPositionRow } | { kind: "details"; row: OrgPositionRow }
  | { kind: "end"; a: OrgAssignmentRow } | { kind: "placement"; a: OrgAssignmentRow } | null;

export function PositionsManager({ rows, meta, chart, perms, focusId }: Props) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [dlg, setDlg] = useState<Dialog>(() => { const r = focusId !== null ? rows.find((x) => x.id === focusId) : undefined; return r ? { kind: "details", row: r } : null; });
  const [reparent, setReparent] = useState<ReparentRequest | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [search, setSearch] = useState(sp.get("search") ?? "");
  const label = (n: { title: string; title_en?: string | null; title_ar?: string | null }) => positionLabel(n, locale);

  const setParam = (k: string, v: string) => {
    const q = new URLSearchParams(sp.toString());
    if (v) q.set(k, v); else q.delete(k);
    if (k !== "page") q.delete("page");
    router.push(`${pathname}?${q.toString()}`);
  };

  const done = (msg: string) => { setDlg(null); setFlash(msg); router.refresh(); };
  const startReparent = (row: OrgPositionRow, toId: number | null) => {
    const desc = descendantIds(chart.positions, row.id);
    const to = toId === null ? null : chart.positions.find((n) => n.id === toId) ?? null;
    const branch = [...desc].map((d) => chart.positions.find((n) => n.id === d)).filter((x): x is NonNullable<typeof x> => !!x);
    setDlg(null);
    setReparent({ positionId: row.id, positionTitle: label(row), fromId: row.parent?.id ?? null, fromTitle: row.parent?.title ?? null, toId, toTitle: to ? label(to) : null, branchCount: 1 + desc.size, branchTitles: branch.slice(0, 6).map(label) });
  };

  return (
    <div className="space-y-4" data-testid="positions-manager">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[12rem] flex-1">
          <TextField id="pos-search" label={t("org.positions.search")} value={search} onChange={setSearch} />
        </div>
        <Button type="button" variant="ghost" data-testid="pos-search-go" onClick={() => setParam("search", search.trim())}>{t("org.positions.apply")}</Button>
        <div className="w-44"><SelectField id="pos-dept" label={t("org.chart.department")} value={sp.get("department_id") ?? ""} onChange={(v) => setParam("department_id", v)} options={[{ value: "", label: t("org.chart.allDepartments") }, ...chart.departments.map((d) => ({ value: String(d.id), label: d.name }))]} /></div>
        <div className="w-40"><SelectField id="pos-status" label={t("org.positions.status")} value={sp.get("status") ?? "active"} onChange={(v) => setParam("status", v)} options={[{ value: "active", label: t("org.status.active") }, { value: "archived", label: t("org.status.archived") }, ...(perms.positions ? [{ value: "removed", label: t("org.status.removed") }] : []), { value: "all", label: t("org.status.all") }]} /></div>
        <div className="w-40"><SelectField id="pos-occ" label={t("org.positions.occupancy")} value={sp.get("occupancy") ?? ""} onChange={(v) => setParam("occupancy", v)} options={[{ value: "", label: t("org.occupancy.any") }, { value: "vacant", label: t("org.vacant") }, { value: "occupied", label: t("org.occupancy.occupied") }]} /></div>
        {perms.positions ? <Button type="button" data-testid="pos-create" onClick={() => setDlg({ kind: "create" })}>{t("org.positions.create")}</Button> : null}
      </div>
      {flash ? <p role="status" data-testid="pos-flash" className="rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground">{flash}</p> : null}

      {rows.length === 0 ? (
        <p data-testid="pos-empty" className="rounded-xl border border-border bg-surface p-6 text-center text-sm text-foreground-muted">{t("org.positions.empty")}</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-surface">
          <table className="w-full min-w-[56rem] text-start text-sm" data-testid="pos-table">
            <thead className="bg-surface-muted text-xs uppercase text-foreground-muted"><tr>
              {["code", "title", "department", "reportsTo", "holder", "acting", "deputies", "status", "actions"].map((c) => <th key={c} className="px-3 py-2 text-start font-semibold">{t(`org.positions.col.${c}`)}</th>)}
            </tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} data-testid={`pos-row-${r.id}`} className="border-t border-border align-top">
                  <td className="px-3 py-2 font-mono text-xs">{r.code}</td>
                  <td className="px-3 py-2 font-medium text-foreground" dir="auto">{label(r)}{r.kind === "body" ? <span className="ms-2 rounded bg-surface-muted px-1.5 text-[10px]">{t("org.kind.body")}</span> : null}</td>
                  <td className="px-3 py-2">{r.department?.name ?? "—"}</td>
                  <td className="px-3 py-2" dir="auto">{r.parent?.title ?? t("org.reparent.topLevel")}</td>
                  <td className="px-3 py-2">{r.primary ? <PersonChip p={r.primary} size={24} sub={false} /> : r.kind === "position" ? <span className="font-semibold text-danger" data-testid={`pos-vacant-${r.id}`}>{t("org.vacant")}</span> : "—"}</td>
                  <td className="px-3 py-2">{r.acting ? <PersonChip p={r.acting} size={24} sub={false} /> : "—"}</td>
                  <td className="px-3 py-2">{r.deputies.length ? r.deputies.map((d: OrgPerson) => d.name).join(", ") : "—"}</td>
                  <td className="px-3 py-2"><span className={`rounded-full px-2 py-0.5 text-xs ${r.status === "active" ? "bg-surface-muted text-foreground" : "bg-danger-surface text-danger"}`}>{t(`org.status.${r.status}`)}</span></td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap gap-1">
                      <RowBtn id={`pos-details-${r.id}`} onClick={() => setDlg({ kind: "details", row: r })}>{t("org.positions.details")}</RowBtn>
                      {perms.positions && r.status === "active" ? <RowBtn id={`pos-edit-${r.id}`} onClick={() => setDlg({ kind: "edit", row: r })}>{t("org.positions.edit")}</RowBtn> : null}
                      {perms.assignments && r.status === "active" && r.kind === "position" ? <RowBtn id={`pos-assign-${r.id}`} onClick={() => setDlg({ kind: "assign", row: r })}>{t("org.positions.assign")}</RowBtn> : null}
                      {perms.reporting && r.status === "active" ? <RowBtn id={`pos-reparent-${r.id}`} onClick={() => setDlg({ kind: "reparent", row: r })}>{t("org.positions.reparent")}</RowBtn> : null}
                      {perms.positions && r.status === "active" ? <RowBtn id={`pos-archive-${r.id}`} onClick={() => setDlg({ kind: "archive", row: r })}>{t("org.positions.archive")}</RowBtn> : null}
                      {perms.positions && r.status !== "removed" ? <RowBtn id={`pos-delete-${r.id}`} onClick={() => setDlg({ kind: "delete", row: r })}>{t("org.positions.delete")}</RowBtn> : null}
                      {perms.positions && (r.status === "archived" || r.status === "removed") ? <RowBtn id={`pos-restore-${r.id}`} onClick={() => setDlg({ kind: "restore", row: r })}>{t("org.positions.restore")}</RowBtn> : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="flex items-center justify-between text-sm text-foreground-muted" data-testid="pos-pager">
        <span>{t("org.positions.total", { count: meta.total })}</span>
        <span className="flex items-center gap-2">
          <Button type="button" variant="ghost" className="h-9 px-3" disabled={meta.current_page <= 1} onClick={() => setParam("page", String(meta.current_page - 1))}>{t("org.positions.prev")}</Button>
          <span>{meta.current_page} / {meta.last_page}</span>
          <Button type="button" variant="ghost" className="h-9 px-3" disabled={meta.current_page >= meta.last_page} onClick={() => setParam("page", String(meta.current_page + 1))}>{t("org.positions.next")}</Button>
        </span>
      </div>
      <p className="text-xs text-foreground-muted">{t("org.positions.legacyNote")} <Link href="/organization-chart" className="underline">{t("org.chart.title")}</Link></p>

      {dlg?.kind === "create" || dlg?.kind === "edit" ? <PositionForm dlg={dlg} chart={chart} perms={perms} onClose={() => setDlg(null)} onDone={done} /> : null}
      {dlg?.kind === "assign" ? <AssignForm row={dlg.row} onClose={() => setDlg(null)} onDone={done} canEditOccupancy={perms.positions} onEditOccupancy={() => setDlg({ kind: "edit", row: dlg.row })} /> : null}
      {dlg?.kind === "archive" || dlg?.kind === "restore" ? <ReasonAction kind={dlg.kind} row={dlg.row} departments={chart?.departments} onClose={() => setDlg(null)} onDone={done} /> : null}
      {dlg?.kind === "delete" ? <RemovePosition row={dlg.row} chart={chart} onClose={() => setDlg(null)} onDone={done} /> : null}
      {dlg?.kind === "end" || dlg?.kind === "placement" ? <AssignmentAction dlg={dlg} onClose={() => setDlg(null)} onDone={done} /> : null}
      {dlg?.kind === "reparent" ? <ReparentPick row={dlg.row} chart={chart} onClose={() => setDlg(null)} onPick={(to) => startReparent(dlg.row, to)} /> : null}
      {dlg?.kind === "details" ? <Details row={dlg.row} perms={perms} onClose={() => setDlg(null)} onEnd={(a) => setDlg({ kind: "end", a })} onPlace={(a) => setDlg({ kind: "placement", a })} onDone={done} /> : null}
      <ReparentDialog req={reparent} onClose={() => setReparent(null)} onDone={() => setFlash(t("org.positions.reparented"))} />
    </div>
  );
}

function RowBtn({ id, onClick, children }: { id: string; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" data-testid={id} onClick={onClick} className="rounded-md border border-border bg-surface px-2 py-1 text-xs font-medium text-foreground hover:bg-surface-muted">{children}</button>;
}

function useCall(onDone: (msg: string) => void) {
  const { t, locale } = useI18n();
  const [pending, setPending] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string[]>>({});
  const [conflict, setConflict] = useState<ConflictInfo | null>(null);
  const run = async (method: "POST" | "PUT", url: string, body: unknown, okKey: string) => {
    if (pending) return;
    setPending(true); setErr(null); setFields({}); setConflict(null);
    const r = await orgCall(method, url, body);
    setPending(false);
    if (r.ok) { onDone(t(okKey)); return; }
    setFields(r.errors);
    const info = parseConflict(r.data, r.code);
    if (info) { setConflict(info); setErr(t(orgErrorKey(r, ORG_ERROR_CODES))); return; }
    if (r.code === "duplicate_assignment" && r.earliestStart) setErr(t("org.errors.duplicate_assignment_date", { date: formatDate(locale, r.earliestStart) }));
    else if ((r.code === "primary_conflict" || r.code === "acting_conflict") && r.earliestStart) setErr(t("org.errors.seat_held_until", { date: formatDate(locale, r.earliestStart) }));
    else setErr(t(r.status === 422 && !r.code ? "forms.validation" : orgErrorKey(r, ORG_ERROR_CODES)));
  };
  const fe = (k: string): string | null => { const m = fields[k]?.[0]; return m ? t(`forms.errors.${m}`) === `forms.errors.${m}` ? t("forms.errors.invalid") : t(`forms.errors.${m}`) : null; };
  return { pending, err, run, fe, conflict };
}

function Footer({ onClose, onSubmit, pending, testId, label }: { onClose: () => void; onSubmit: () => void; pending: boolean; testId: string; label: string }) {
  const { t } = useI18n();
  return (
    <div className="flex justify-end gap-2">
      <Button type="button" variant="ghost" data-modal-cancel onClick={onClose}>{t("forms.cancel")}</Button>
      <Button type="button" onClick={onSubmit} loading={pending} data-testid={testId}>{label}</Button>
    </div>
  );
}

export function PositionForm({ dlg, chart, perms, onClose, onDone, presetParent }: { presetParent?: number; dlg: { kind: "create" } | { kind: "edit"; row: OrgPositionRow }; chart: OrgChart; perms: ManagerPerms; onClose: () => void; onDone: (m: string) => void }) {
  const { t, locale } = useI18n();
  const row = dlg.kind === "edit" ? dlg.row : null;
  const [f, setF] = useState({ code: row?.code ?? "", title: row?.title ?? "", title_en: row?.title_en ?? "", title_ar: row?.title_ar ?? "", department_id: row?.department ? String(row.department.id) : "", parent_id: presetParent ? String(presetParent) : "", kind: row?.kind ?? "position", description: row?.description ?? "", occupancy_type: row?.occupancy_type ?? "single", capacity: row?.capacity ? String(row.capacity) : "", reason: "" });
  const { pending, err, run, fe } = useCall(onDone);
  const [local, setLocal] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (v: string) => setF((s) => ({ ...s, [k]: v }));
  const submit = () => {
    if (!reasonValid(f.reason)) { setLocal(t("org.errors.reason")); return; }
    setLocal(null);
    const body: Record<string, unknown> = { code: f.code.trim(), title: f.title.trim(), title_en: f.title_en.trim() || null, title_ar: f.title_ar.trim() || null, department_id: f.department_id ? Number(f.department_id) : null, kind: f.kind, description: f.description.trim() || null, occupancy_type: f.kind === "body" ? "single" : f.occupancy_type, capacity: f.kind !== "body" && f.occupancy_type === "multiple" && f.capacity.trim() ? Number(f.capacity) : null, reason: f.reason.trim() };
    if (!row && f.parent_id) body.parent_id = Number(f.parent_id);
    if (row) run("PUT", `/api/organization/positions/${row.id}`, body, "org.positions.saved");
    else run("POST", "/api/organization/positions", body, "org.positions.created");
  };
  return (
    <Modal open title={t(row ? "org.positions.editTitle" : "org.positions.createTitle")} onClose={onClose} footer={<Footer onClose={onClose} onSubmit={submit} pending={pending} testId="pos-form-submit" label={t("forms.save")} />}>
      <div className="space-y-3" data-testid="pos-form">
        <TextField id="pf-code" label={t("org.positions.col.code")} value={f.code} onChange={set("code")} required maxLength={40} error={fe("code")} dir="ltr" />
        <TextField id="pf-title" label={t("org.positions.fieldTitle")} value={f.title} onChange={set("title")} required maxLength={160} error={fe("title")} />
        <TextField id="pf-title-en" label={t("org.positions.fieldTitleEn")} value={f.title_en} onChange={set("title_en")} maxLength={160} dir="ltr" />
        <TextField id="pf-title-ar" label={t("org.positions.fieldTitleAr")} value={f.title_ar} onChange={set("title_ar")} maxLength={160} dir="rtl" />
        <SelectField id="pf-dept" label={t("org.chart.department")} value={f.department_id} onChange={set("department_id")} options={[{ value: "", label: "—" }, ...chart.departments.map((d) => ({ value: String(d.id), label: d.name }))]} />
        <SelectField id="pf-kind" label={t("org.positions.kind")} value={f.kind} onChange={set("kind")} options={[{ value: "position", label: t("org.kind.position") }, { value: "body", label: t("org.kind.body") }]} />
        <p className="text-xs text-foreground-muted" data-testid="pf-kind-help">{t(`org.kindHelp.${f.kind}`)}</p>
        {f.kind === "position" ? (
          <div className="space-y-2 rounded-md border border-border p-3" data-testid="pos-occupancy-block">
            <SelectField id="pf-occupancy" label={t("org.occ.label")} value={f.occupancy_type} onChange={set("occupancy_type")} options={[{ value: "single", label: t("org.occ.single") }, { value: "multiple", label: t("org.occ.multiple") }]} />
            <p className="text-xs text-foreground-muted" data-testid="pos-occupancy-help">{t(f.occupancy_type === "multiple" ? "org.occ.multipleHelp" : "org.occ.singleHelp")}</p>
            {f.occupancy_type === "multiple" ? <TextField id="pf-capacity" label={t("org.occ.capacity")} value={f.capacity} onChange={set("capacity")} maxLength={6} error={fe("capacity")} dir="ltr" /> : null}
            {f.occupancy_type === "multiple" ? <p className="text-xs text-foreground-muted">{t("org.occ.capacityHelp")}</p> : null}
          </div>
        ) : <p className="text-xs text-foreground-muted" data-testid="pos-body-help">{t("org.kindHelp.body")}</p>}
        {!row && perms.reporting ? <SelectField id="pf-parent" label={t("org.positions.col.reportsTo")} value={f.parent_id} onChange={set("parent_id")} options={[{ value: "", label: t("org.reparent.topLevel") }, ...chart.positions.filter((n) => n.status === "active").map((n) => ({ value: String(n.id), label: `${positionLabel(n, locale)} (${n.code})` }))]} /> : null}
        <TextAreaField id="pf-desc" label={t("org.positions.description")} value={f.description} onChange={set("description")} maxLength={2000} />
        <TextAreaField id="pf-reason" label={`${t("org.reason")} (${t("org.optional")})`} value={f.reason} onChange={set("reason")} maxLength={REASON_MAX} />
        {local ?? err ? <div data-testid="pos-form-error"><Alert message={(local ?? err)!} /></div> : null}
      </div>
    </Modal>
  );
}

export function AssignForm({ row, onClose, onDone, canEditOccupancy = false, onEditOccupancy }: { row: OrgPositionRow; onClose: () => void; onDone: (m: string) => void; canEditOccupancy?: boolean; onEditOccupancy?: () => void }) {
  const { t } = useI18n();
  const [act, setAct] = useState<{ kind: "end" | "void" | "correct" | "reinstate"; c: ConflictItem } | null>(null);
  const [q, setQ] = useState("");
  const [cands, setCands] = useState<OrgPerson[] | null>(null);
  const [emp, setEmp] = useState("");
  const [type, setType] = useState("primary");
  const [starts, setStarts] = useState("");
  const [ends, setEnds] = useState("");
  const [reason, setReason] = useState("");
  const [local, setLocal] = useState<string | null>(null);
  const { pending, err, run, fe, conflict } = useCall(onDone);
  useEffect(() => {
    let live = true;
    const h = setTimeout(() => {
      orgCall("GET", `/api/organization/eligible-employees${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ""}`).then((r) => {
        if (!live) return;
        const d = (r.data as { data?: OrgPerson[] } | null)?.data;
        setCands(r.ok && Array.isArray(d) ? d : []);
      });
    }, 200);
    return () => { live = false; clearTimeout(h); };
  }, [q]);
  const submit = () => {
    if (!emp) { setLocal(t("org.assign.chooseEmployee")); return; }
    if (!reasonValid(reason)) { setLocal(t("org.errors.reason")); return; }
    setLocal(null);
    run("POST", `/api/organization/positions/${row.id}/assignments`, { employee_id: Number(emp), type, ...(starts ? { starts_on: starts } : {}), ...(ends ? { ends_on: ends } : {}), reason: reason.trim() }, "org.assign.done");
  };
  if (act) {
    const a = toAssignmentRow(act.c, { id: row.id, code: row.code, title: row.title });
    return act.kind === "end"
      ? <AssignmentAction dlg={{ kind: "end", a }} onClose={() => setAct(null)} onDone={onDone} />
      : <AssignmentCorrection kind={act.kind === "correct" ? "replace" : act.kind} a={a} onClose={() => setAct(null)} onDone={onDone} />;
  }
  return (
    <Modal open title={t("org.assign.title", { position: row.title })} onClose={onClose} footer={<Footer onClose={onClose} onSubmit={submit} pending={pending} testId="assign-submit" label={t("org.positions.assign")} />}>
      <div className="space-y-3" data-testid="assign-form">
        <TextField id="as-q" label={t("org.assign.findEmployee")} value={q} onChange={setQ} />
        <SelectField id="as-emp" label={t("org.assign.employee")} value={emp} onChange={setEmp} required options={[{ value: "", label: cands === null ? t("org.panel.loading") : t("org.assign.chooseEmployee") }, ...(cands ?? []).map((c) => ({ value: String(c.id), label: `${c.name}${c.job_title ? ` · ${c.job_title}` : ""}` }))]} />
        <SelectField id="as-type" label={t("org.assign.type")} value={type} onChange={setType} options={[{ value: "primary", label: t("org.type.primary") }, { value: "acting", label: t("org.type.acting") }, { value: "deputy", label: t("org.type.deputy") }]} />
        <p className="text-xs text-foreground-muted" data-testid="as-type-help">{t(`org.typeHelp.${type}`)}</p>
        <OccupancySummary type={row.occupancy_type} capacity={row.capacity} headcount={row.headcount} testId="as-occupancy" />
        {type === "primary" ? <PrimaryHint type={row.occupancy_type} capacity={row.capacity} headcount={row.headcount} /> : <p className="text-xs text-foreground-muted">{t(`org.assign.hint.${type}`)}</p>}
        <TextField id="as-start" type="date" label={t("org.assign.startsOn")} value={starts} onChange={setStarts} error={fe("starts_on")} />
        <TextField id="as-end" type="date" label={t("org.assign.endsOn")} value={ends} onChange={setEnds} error={fe("ends_on")} />
        <TextAreaField id="as-reason" label={`${t("org.reason")} (${t("org.optional")})`} value={reason} onChange={setReason} maxLength={REASON_MAX} />
        {conflict && !local ? <ConflictPanel info={conflict} onAction={(kind, c) => setAct({ kind, c })} canEditOccupancy={canEditOccupancy} onEditOccupancy={onEditOccupancy} /> : null}
        {local ?? (conflict ? null : err) ? <div data-testid="assign-error"><Alert message={(local ?? err)!} />{conflict ? null : <p className="mt-1 text-xs text-foreground-muted" data-testid="assign-correction-hint">{t("org.correction.hintWrongPerson")}</p>}</div> : null}
      </div>
    </Modal>
  );
}

export function ReasonAction({ kind, row, onClose, onDone, departments }: { kind: "archive" | "restore" | "delete"; row: OrgPositionRow; onClose: () => void; onDone: (m: string) => void; departments?: { id: number; name: string }[] }) {
  const { t } = useI18n();
  const [reason, setReason] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [dept, setDept] = useState("");
  const [local, setLocal] = useState<string | null>(null);
  const { pending, err, run } = useCall(onDone);
  const submit = () => {
    if (!reasonValid(reason)) { setLocal(t("org.errors.reason")); return; }
    if (kind === "delete" && !confirm) { setLocal(t("org.correction.confirmRequired")); return; }
    setLocal(null);
    const body: Record<string, unknown> = { reason: reason.trim() };
    if (kind === "delete") body.confirm = true;
    if (kind === "restore" && dept !== "") body.department_id = dept === "none" ? null : Number(dept);
    run("POST", `/api/organization/positions/${row.id}/${kind}`, body, `org.positions.${kind}Done`);
  };
  return (
    <Modal open title={t(`org.positions.${kind}Title`, { position: row.title })} onClose={onClose} footer={<Footer onClose={onClose} onSubmit={submit} pending={pending} testId={`${kind}-submit`} label={t(`org.positions.${kind}`)} />}>
      <div className="space-y-3" data-testid={`${kind}-form`}>
        <p className="text-sm text-foreground-muted">{t(`org.positions.${kind}Body`)}</p>
        {kind === "restore" && departments ? <SelectField id="ra-dept" label={t("org.positions.restoreDept")} value={dept} onChange={setDept} options={[{ value: "", label: t("org.positions.restoreDeptKeep") }, { value: "none", label: t("org.positions.restoreDeptNone") }, ...departments.map((d) => ({ value: String(d.id), label: d.name }))]} /> : null}
        <TextAreaField id="ra-reason" label={`${t("org.reason")} (${t("org.optional")})`} value={reason} onChange={setReason} maxLength={REASON_MAX} />
        {kind === "delete" ? <label className="flex items-start gap-2 text-sm"><input id="ra-confirm" type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} className="mt-1" /><span>{t("org.positions.deleteConfirm")}</span></label> : null}
        {local ?? err ? <div data-testid={`${kind}-error`}><Alert message={(local ?? err)!} /></div> : null}
      </div>
    </Modal>
  );
}


type CorrectionKind = "void" | "replace" | "reinstate";

/** FINAL-V3 administrative corrections: void a mistaken assignment, replace the incumbent atomically, or reinstate one ended by mistake. Same API from the chart panel and the structured editor. */
export function AssignmentCorrection({ kind, a, onClose, onDone }: { kind: CorrectionKind; a: OrgAssignmentRow; onClose: () => void; onDone: (m: string) => void }) {
  const { t, locale } = useI18n();
  const [reason, setReason] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [mode, setMode] = useState<"correction" | "handover">("correction");
  const [q, setQ] = useState("");
  const [cands, setCands] = useState<OrgPerson[] | null>(null);
  const [emp, setEmp] = useState("");
  const [eff, setEff] = useState("");
  const [ends, setEnds] = useState("");
  const [local, setLocal] = useState<string | null>(null);
  const { pending, err, run, fe } = useCall(onDone);
  useEffect(() => {
    if (kind !== "replace") return;
    let live = true;
    const h = setTimeout(() => {
      orgCall("GET", `/api/organization/eligible-employees${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ""}`).then((r) => {
        if (!live) return;
        const d = (r.data as { data?: OrgPerson[] } | null)?.data;
        setCands(r.ok && Array.isArray(d) ? d.filter((c) => c.id !== a.employee?.id) : []);
      });
    }, 200);
    return () => { live = false; clearTimeout(h); };
  }, [q, kind, a.employee?.id]);
  const submit = () => {
    if (kind === "replace" && !emp) { setLocal(t("org.assign.chooseEmployee")); return; }
    if (!reasonValid(reason)) { setLocal(t("org.errors.reason")); return; }
    if (!confirm) { setLocal(t("org.correction.confirmRequired")); return; }
    setLocal(null);
    if (kind === "void") run("POST", `/api/organization/assignments/${a.id}/void`, { reason: reason.trim(), confirm: true }, "org.correction.voidDone");
    else if (kind === "reinstate") run("POST", `/api/organization/assignments/${a.id}/reinstate`, { ...(ends ? { ends_on: ends } : {}), reason: reason.trim(), confirm: true }, "org.correction.reinstateDone");
    else run("POST", `/api/organization/assignments/${a.id}/replace`, { employee_id: Number(emp), mode, ...(eff ? { effective_on: eff } : {}), reason: reason.trim(), confirm: true }, "org.correction.replaceDone");
  };
  return (
    <Modal open title={t(`org.correction.title_${kind}`)} onClose={onClose} footer={<Footer onClose={onClose} onSubmit={submit} pending={pending} testId={`correction-${kind}-submit`} label={t(`org.correction.${kind}`)} />}>
      <div className="space-y-3" data-testid={`correction-${kind}-form`}>
        <p className="text-sm text-foreground">{a.employee?.name} · {t(`org.type.${a.type}`)} · {a.position?.title} · {formatDate(locale, a.starts_on)}{" → "}{a.ends_on ? formatDate(locale, a.ends_on) : t("org.details.open")}</p>
        <p className="text-sm text-foreground-muted">{t(`org.correction.body${kind === "void" ? "Void" : kind === "replace" ? "Replace" : "Reinstate"}`)}</p>
        {kind === "replace" ? (
          <>
            <fieldset className="space-y-1" data-testid="correction-mode">
              <legend className="text-sm font-medium text-foreground">{t("org.correction.mode")}</legend>
              {(["correction", "handover"] as const).map((m) => (
                <label key={m} className="flex items-center gap-2 text-sm text-foreground"><input type="radio" name="corr-mode" data-testid={`correction-mode-${m}`} checked={mode === m} onChange={() => setMode(m)} className="accent-brand-accent" />{t(m === "correction" ? "org.correction.modeCorrection" : "org.correction.modeHandover")}</label>
              ))}
              <p className="text-xs text-foreground-muted">{t(mode === "correction" ? "org.correction.modeHelpCorrection" : "org.correction.modeHelpHandover")}</p>
            </fieldset>
            <TextField id="cr-q" label={t("org.assign.findEmployee")} value={q} onChange={setQ} />
            <SelectField id="cr-emp" label={t("org.correction.replacement")} value={emp} onChange={setEmp} required options={[{ value: "", label: cands === null ? t("org.panel.loading") : t("org.assign.chooseEmployee") }, ...(cands ?? []).map((c) => ({ value: String(c.id), label: `${c.name}${c.job_title ? ` · ${c.job_title}` : ""}` }))]} />
            <TextField id="cr-eff" type="date" label={t("org.correction.effectiveOn")} value={eff} onChange={setEff} error={fe("effective_on")} />
          </>
        ) : null}
        {kind === "reinstate" ? <TextField id="cr-ends" type="date" label={t("org.correction.endsOnOptional")} value={ends} onChange={setEnds} error={fe("ends_on")} /> : null}
        <TextAreaField id="cr-reason" label={`${t("org.reason")} (${t("org.optional")})`} value={reason} onChange={setReason} maxLength={REASON_MAX} />
        <CheckboxField id="cr-confirm" label={t("org.correction.confirm")} checked={confirm} onChange={setConfirm} />
        {local ?? err ? <div data-testid={`correction-${kind}-error`}><Alert message={(local ?? err)!} /></div> : null}
      </div>
    </Modal>
  );
}

export function AssignmentAction({ dlg, onClose, onDone }: { dlg: { kind: "end"; a: OrgAssignmentRow } | { kind: "placement"; a: OrgAssignmentRow }; onClose: () => void; onDone: (m: string) => void }) {
  const { t } = useI18n();
  const [reason, setReason] = useState("");
  const [ends, setEnds] = useState("");
  const [local, setLocal] = useState<string | null>(null);
  const { pending, err, run, fe } = useCall(onDone);
  const submit = () => {
    if (!reasonValid(reason)) { setLocal(t("org.errors.reason")); return; }
    setLocal(null);
    if (dlg.kind === "end") run("POST", `/api/organization/assignments/${dlg.a.id}/end`, { ...(ends ? { ends_on: ends } : {}), reason: reason.trim() }, "org.assignment.ended");
    else run("POST", `/api/organization/assignments/${dlg.a.id}/placement`, { reason: reason.trim() }, "org.assignment.placed");
  };
  return (
    <Modal open title={t(dlg.kind === "end" ? "org.assignment.endTitle" : "org.assignment.placementTitle")} onClose={onClose} footer={<Footer onClose={onClose} onSubmit={submit} pending={pending} testId={`assignment-${dlg.kind}-submit`} label={t(dlg.kind === "end" ? "org.assignment.end" : "org.assignment.makePlacement")} />}>
      <div className="space-y-3" data-testid={`assignment-${dlg.kind}-form`}>
        <p className="text-sm text-foreground">{dlg.a.employee?.name} · {t(`org.type.${dlg.a.type}`)} · {dlg.a.position?.title}</p>
        {dlg.kind === "end" ? <TextField id="ae-end" type="date" label={t("org.assign.endsOnOptional")} value={ends} onChange={setEnds} error={fe("ends_on")} /> : <p className="text-sm text-foreground-muted">{t("org.assignment.placementBody")}</p>}
        <TextAreaField id="ae-reason" label={`${t("org.reason")} (${t("org.optional")})`} value={reason} onChange={setReason} maxLength={REASON_MAX} />
        {local ?? err ? <div data-testid={`assignment-${dlg.kind}-error`}><Alert message={(local ?? err)!} /></div> : null}
      </div>
    </Modal>
  );
}

function ReparentPick({ row, chart, onClose, onPick }: { row: OrgPositionRow; chart: OrgChart; onClose: () => void; onPick: (to: number | null) => void }) {
  const { t, locale } = useI18n();
  const [to, setTo] = useState("");
  const blocked = useMemo(() => descendantIds(chart.positions, row.id), [chart.positions, row.id]);
  const opts = chart.positions.filter((n) => n.status === "active" && n.id !== row.id && !blocked.has(n.id));
  return (
    <Modal open title={t("org.positions.reparentTitle", { position: row.title })} onClose={onClose} footer={
      <div className="flex justify-end gap-2"><Button type="button" variant="ghost" data-modal-cancel onClick={onClose}>{t("forms.cancel")}</Button>
        <Button type="button" disabled={!to} data-testid="reparent-pick-continue" onClick={() => onPick(to === "root" ? null : Number(to))}>{t("org.panel.continue")}</Button></div>}>
      <div data-testid="reparent-pick"><SelectField id="rp-to" label={t("org.panel.newParent")} value={to} onChange={setTo} options={[{ value: "", label: t("org.panel.chooseParent") }, { value: "root", label: t("org.reparent.topLevel") }, ...opts.map((n) => ({ value: String(n.id), label: `${positionLabel(n, locale)} (${n.code})` }))]} /></div>
    </Modal>
  );
}

export function Details({ row, perms, onClose, onEnd, onPlace, onDone }: { row: OrgPositionRow; perms: ManagerPerms; onClose: () => void; onEnd: (a: OrgAssignmentRow) => void; onPlace: (a: OrgAssignmentRow) => void; onDone: (m: string) => void }) {
  const { t, locale } = useI18n();
  const [corr, setCorr] = useState<{ kind: CorrectionKind; a: OrgAssignmentRow } | null>(null);
  const [closed, setClosed] = useState<OrgAssignmentRow[]>([]);
  const [live, setLive] = useState<OrgAssignmentRow[] | null>(null);
  const [hist, setHist] = useState<{ assignments: OrgAssignmentRow[]; reporting: { from_parent: { title: string | null } | null; to_parent: { title: string | null } | null; reason: string; changed_at: string }[] } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    orgCall("GET", `/api/organization/positions/${row.id}`).then((r) => {
      if (!live) return;
      const d = (r.data as { data?: { assignments?: OrgAssignmentRow[]; closed_assignments?: OrgAssignmentRow[] } } | null)?.data;
      if (r.ok && Array.isArray(d?.assignments)) { setLive(d!.assignments!); setClosed(Array.isArray(d?.closed_assignments) ? d!.closed_assignments! : []); } else setFailed(true);
    });
    if (perms.history) {
      orgCall("GET", `/api/organization/positions/${row.id}/history`).then((h) => {
        if (!live) return;
        const hd = (h.data as { data?: typeof hist } | null)?.data;
        if (h.ok && hd) setHist(hd);
      });
    }
    return () => { live = false; };
  }, [row.id, perms.history]);
  return (
    <Modal open title={`${positionLabel(row, locale)} (${row.code})`} onClose={onClose} footer={<div className="flex justify-end"><Button type="button" variant="ghost" onClick={onClose}>{t("forms.close")}</Button></div>}>
      <div className="space-y-4 text-sm" data-testid="pos-details">
        {row.description ? <p className="text-foreground-muted">{row.description}</p> : null}
        {row.kind === "position" ? <OccupancySummary type={row.occupancy_type} capacity={row.capacity} headcount={row.headcount} testId="details-occupancy" /> : null}
        <section>
          <h3 className="mb-1 font-semibold text-foreground">{t("org.details.current")}</h3>
          {failed ? <Alert message={t("forms.unavailable")} /> : live === null ? <p className="text-foreground-muted">{t("org.panel.loading")}</p> : live.length === 0 ? <p data-testid="details-no-assignments" className="text-foreground-muted">{t("org.details.none")}</p> : (
            <ul className="space-y-2">{live.map((a) => (
              <li key={a.id} data-testid={`details-assignment-${a.id}`} className="rounded-lg border border-border p-2">
                <p className="font-medium text-foreground">{a.employee?.name} · {t(`org.type.${a.type}`)}{a.is_primary_placement ? ` · ${t("org.details.placement")}` : ""}{a.scheduled ? ` · ${t("org.details.scheduled")}` : ""}</p>
                <p className="text-xs text-foreground-muted">{formatDate(locale, a.starts_on)} → {a.ends_on ? formatDate(locale, a.ends_on) : t("org.details.open")}</p>
                {perms.assignments ? (
                  <div className="mt-1 flex gap-1">
                    <RowBtn id={`details-end-${a.id}`} onClick={() => onEnd(a)}>{t("org.assignment.end")}</RowBtn>
                    {a.type !== "deputy" && !a.is_primary_placement ? <RowBtn id={`details-place-${a.id}`} onClick={() => onPlace(a)}>{t("org.assignment.makePlacement")}</RowBtn> : null}
                    <RowBtn id={`details-replace-${a.id}`} onClick={() => setCorr({ kind: "replace", a })}>{t("org.correction.openReplace")}</RowBtn>
                    <RowBtn id={`details-void-${a.id}`} onClick={() => setCorr({ kind: "void", a })}>{t("org.correction.openVoid")}</RowBtn>
                  </div>
                ) : null}
              </li>))}</ul>)}
          {perms.assignments && closed.length > 0 ? (
            <div className="mt-3" data-testid="details-closed">
              <h4 className="mb-1 text-xs font-semibold uppercase text-foreground-muted">{t("org.correction.recentlyClosed")}</h4>
              <ul className="space-y-2">{closed.map((a) => (
                <li key={a.id} data-testid={`details-closed-${a.id}`} className="rounded-lg border border-border p-2">
                  <p className="font-medium text-foreground">{a.employee?.name} · {t(`org.type.${a.type}`)}</p>
                  <p className="text-xs text-foreground-muted">{formatDate(locale, a.starts_on)} → {a.ends_on ? formatDate(locale, a.ends_on) : t("org.details.open")}</p>
                  <div className="mt-1 flex gap-1">
                    <RowBtn id={`details-closed-void-${a.id}`} onClick={() => setCorr({ kind: "void", a })}>{t("org.correction.openVoid")}</RowBtn>
                    <RowBtn id={`details-closed-reinstate-${a.id}`} onClick={() => setCorr({ kind: "reinstate", a })}>{t("org.correction.openReinstate")}</RowBtn>
                  </div>
                </li>))}</ul>
            </div>) : null}
        </section>
        {perms.history ? (
          <section data-testid="details-history">
            <h3 className="mb-1 font-semibold text-foreground">{t("org.details.history")}</h3>
            {hist === null ? <p className="text-foreground-muted">{t("org.panel.loading")}</p> : (
              <>
                <ul className="space-y-1">{hist.assignments.map((a) => <li key={a.id} className="text-xs text-foreground-muted" data-testid={`history-assignment-${a.id}`}>{a.employee?.name} · {t(`org.type.${a.type}`)} · {t(`org.assignmentStatus.${a.status}`)} · {formatDate(locale, a.starts_on)} → {a.ends_on ? formatDate(locale, a.ends_on) : t("org.details.open")}{a.end_cause === "correction" ? ` · ${t("org.correction.voidedLabel")}` : a.end_cause === "replaced" ? ` · ${t("org.correction.replacedLabel")}` : a.end_cause ? ` · ${a.end_cause}` : ""}{perms.assignments && ((a.status === "cancelled" && a.end_cause === "correction") || (a.status === "ended" && (a.end_cause === "manual" || a.end_cause === "replaced"))) ? <> {" "}<RowBtn id={`history-reinstate-${a.id}`} onClick={() => setCorr({ kind: "reinstate", a })}>{t("org.correction.openReinstate")}</RowBtn></> : null}</li>)}</ul>
                <h4 className="mt-2 text-xs font-semibold uppercase text-foreground-muted">{t("org.details.reportingHistory")}</h4>
                <ul className="space-y-1">{hist.reporting.map((h, i) => <li key={i} className="text-xs text-foreground-muted" data-testid={`history-reporting-${i}`}>{(h.from_parent?.title ?? t("org.reparent.topLevel"))} → {(h.to_parent?.title ?? t("org.reparent.topLevel"))} · {h.reason}</li>)}</ul>
              </>)}
          </section>
        ) : null}
        {corr ? <AssignmentCorrection kind={corr.kind} a={corr.a} onClose={() => setCorr(null)} onDone={onDone} /> : null}
      </div>
    </Modal>
  );
}
