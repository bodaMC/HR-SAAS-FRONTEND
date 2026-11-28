"use client";

/* FINAL-V3: explicit cross-department manager scope (employee edit) and the two read-only compatibility reports.
 * Nothing here changes an employee. The scope table is the only new source of truth; legacy flags are never touched. */
import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n/client";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";

type Legacy = { is_hod: boolean; is_team_leader: boolean; designated_department_head: boolean; ceo: boolean; any: boolean };
type Scope = { scope: "none" | "own" | "all" | "departments"; department_ids: number[]; legacy?: Legacy };

export function ManagerScopePanel({ employeeId, departments }: { employeeId: number; departments: { id: number; name: string }[] }) {
  const { t } = useI18n();
  const [state, setState] = useState<Scope | null>(null);
  const [failed, setFailed] = useState(false);
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    fetch(`/api/employees/${employeeId}/manager-scope`).then(async (r) => {
      if (!live) return;
      if (!r.ok) { setFailed(true); return; }
      const d = ((await r.json()) as { data?: Scope }).data;
      if (d) setState(d); else setFailed(true);
    }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [employeeId]);
  const save = async () => {
    if (!state || busy) return;
    setMsg(null); setErr(null);
    if (reason.trim().length > 500) { setErr(t("org.errors.reason")); return; }
    if (state.scope === "departments" && state.department_ids.length === 0) { setErr(t("employeeForm.scope.pickDepartments")); return; }
    setBusy(true);
    try {
      const r = await fetch(`/api/employees/${employeeId}/manager-scope`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ scope: state.scope, department_ids: state.scope === "departments" ? state.department_ids : [], reason: reason.trim() }) });
      if (r.ok) { setMsg(t("employeeForm.scope.saved")); setReason(""); } else setErr(r.status === 403 ? t("employeeForm.scope.forbidden") : t("employeeForm.scope.error"));
    } catch { setErr(t("employeeForm.scope.error")); }
    setBusy(false);
  };
  if (failed) return <p className="mt-6 text-sm text-foreground-muted" data-testid="scope-unavailable">{t("employeeForm.scope.unavailable")}</p>;
  if (!state) return null;
  const radio = (v: Scope["scope"], label: string) => (
    <label className="flex items-center gap-2 text-sm"><input type="radio" name="mgr-scope" data-testid={`scope-${v}`} checked={state.scope === v} disabled={busy} onChange={() => setState({ ...state, scope: v })} />{label}</label>
  );
  return (
    <section className="mt-6 rounded-lg border border-border bg-surface p-4" data-testid="manager-scope-panel">
      <h2 className="text-base font-semibold text-foreground">{t("employeeForm.scope.title")}</h2>
      <p className="mt-1 text-sm text-foreground-muted">{t("employeeForm.scope.help")}</p>
      {state.legacy?.any ? (
        <p className="mt-2 rounded-md border border-border bg-surface-muted p-2 text-sm text-foreground" data-testid="scope-legacy">
          {t("employeeForm.scope.legacyNote")}{" "}
          {[state.legacy.is_hod && t("employeeForm.scope.legacyHod"), state.legacy.is_team_leader && t("employeeForm.scope.legacyTl"), state.legacy.designated_department_head && t("employeeForm.scope.legacyHead"), state.legacy.ceo && t("employeeForm.scope.legacyCeo")].filter(Boolean).join(", ")}
        </p>
      ) : null}
      <div className="mt-3 space-y-2">
        {radio("none", t("employeeForm.scope.none"))}
        {radio("own", t("employeeForm.scope.own"))}
        {radio("departments", t("employeeForm.scope.departments"))}
        {radio("all", t("employeeForm.scope.all"))}
        {state.scope === "departments" ? (
          <div className="max-h-40 space-y-1 overflow-auto ps-6" data-testid="scope-dept-list">
            {departments.map((d) => (
              <label key={d.id} className="flex items-center gap-2 text-sm"><input type="checkbox" data-testid={`scope-dept-${d.id}`} checked={state.department_ids.includes(d.id)} disabled={busy} onChange={(e) => setState({ ...state, department_ids: e.target.checked ? [...state.department_ids, d.id] : state.department_ids.filter((x) => x !== d.id) })} />{d.name}</label>
            ))}
          </div>
        ) : null}
      </div>
      <label className="mt-3 block text-sm font-medium text-foreground" htmlFor="scope-reason">{t("org.reason")} ({t("org.optional")})</label>
      <textarea id="scope-reason" data-testid="scope-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={2} className="mt-1 w-full rounded-md border border-border bg-surface p-2 text-sm" />
      {err ? <div className="mt-2"><Alert message={err} /></div> : null}
      {msg ? <p className="mt-2 text-sm text-success" role="status" data-testid="scope-saved">{msg}</p> : null}
      <Button type="button" className="mt-3" data-testid="scope-save" loading={busy} onClick={save}>{t("employeeForm.scope.save")}</Button>
    </section>
  );
}

type Row = { employee_id: number; employee_number: string | null; name: string; department?: string | null; job_title?: string | null; manager?: string | null; reason: string };

export function CompatibilityReport({ kind }: { kind: "jobTitles" | "managers" }) {
  const { t } = useI18n();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open || rows) return;
    let live = true;
    fetch(kind === "jobTitles" ? "/api/eligibility/job-title-report" : "/api/eligibility/manager-report").then(async (r) => {
      if (!live) return;
      if (!r.ok) { setFailed(true); return; }
      setRows(((await r.json()) as { data?: Row[] }).data ?? []);
    }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [open, rows, kind]);
  return (
    <section className="mt-6 rounded-lg border border-border bg-surface p-4" data-testid={`report-${kind}`}>
      <button type="button" aria-expanded={open} data-testid={`report-${kind}-toggle`} onClick={() => setOpen((v) => !v)} className="text-sm font-semibold text-foreground">
        {t(`eligibilityReport.${kind}.title`)} {open ? "−" : "+"}
      </button>
      {open ? (
        <div className="mt-2">
          <p className="text-xs text-foreground-muted">{t("eligibilityReport.readOnly")}</p>
          {failed ? <p className="mt-2 text-sm text-danger">{t("eligibilityReport.failed")}</p> : null}
          {rows && rows.length === 0 ? <p className="mt-2 text-sm text-foreground-muted" data-testid={`report-${kind}-empty`}>{t("eligibilityReport.empty")}</p> : null}
          {rows && rows.length > 0 ? (
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-sm" data-testid={`report-${kind}-table`}>
                <thead><tr className="text-start text-foreground-muted"><th className="p-1 text-start">{t("eligibilityReport.employee")}</th><th className="p-1 text-start">{t("eligibilityReport.department")}</th><th className="p-1 text-start">{t(kind === "jobTitles" ? "eligibilityReport.jobTitle" : "eligibilityReport.manager")}</th><th className="p-1 text-start">{t("eligibilityReport.reason")}</th></tr></thead>
                <tbody>{rows.map((r) => <tr key={r.employee_id} className="border-t border-border"><td className="p-1" dir="auto">{r.name} {r.employee_number ? `(${r.employee_number})` : ""}</td><td className="p-1" dir="auto">{r.department ?? "—"}</td><td className="p-1" dir="auto">{(kind === "jobTitles" ? r.job_title : r.manager) ?? "—"}</td><td className="p-1">{t(`eligibilityReport.reasons.${r.reason}`)}</td></tr>)}</tbody>
              </table>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
