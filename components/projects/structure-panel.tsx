"use client";

import { useCallback, useEffect, useState } from "react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { SelectField, TextField } from "@/components/ui/form-controls";
import { useI18n } from "@/lib/i18n/client";
import { pCall, pErrorKey, localName, type Abilities, type ScopeAbility } from "@/lib/projects/client";

interface Sub { id: number; code: string; name: string; name_ar: string | null; status: string }
interface Phase { id: number; subproject_id: number | null; code: string; name: string; name_ar: string | null; status: string }
interface Struct { subprojects: Sub[]; phases: Phase[]; manageable: ScopeAbility; staffable: ScopeAbility }
type Target = { kind: "subproject" | "phase"; id: number; name: string; status: string };
const CLOSED = ["completed", "cancelled"];

function Badge({ s }: { s: string }) {
  const { t } = useI18n();
  return <span data-testid={`scope-status-${s}`} className="rounded-full border border-border px-2 py-0.5 text-xs">{t(`projects.scopeStatus.${s}`)}</span>;
}

export function StructurePanel({ id, ab, reloadKey, onChanged }: { id: number; ab: Abilities; reloadKey: number; onChanged: (notice?: string) => void }) {
  const { t, locale } = useI18n();
  const [data, setData] = useState<Struct | null>(null);
  const [dlg, setDlg] = useState<null | { k: "edit"; x: Target } | { k: "close"; x: Target; action: string } | { k: "new" } | { k: "delete"; x: Target }>(null);
  const load = useCallback(() => pCall("GET", `/${id}/structure`).then((r) => { if (r.ok) setData((r.data as { data: Struct }).data); }), [id]);
  useEffect(() => { void load(); }, [load, reloadKey]);
  const m = data?.manageable;
  const nm = (x: { name: string; name_ar: string | null }) => localName(locale, x.name, x.name_ar);
  const canSub = (sid: number) => !!m && (m.project || m.subproject_ids.includes(sid));
  const done = (notice?: string) => { setDlg(null); void load(); onChanged(notice); };
  const row = (x: Target, code: string, perm: boolean) => (
    <li key={`${x.kind}-${x.id}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-2 text-sm" data-testid={`${x.kind}-row`}>
      <span><span dir="ltr" className="text-xs text-foreground-muted">{code}</span> {x.name} <Badge s={x.status} /></span>
      {perm && (
        <span className="flex flex-wrap gap-1">
          <Button variant="ghost" className="h-8 px-2" data-testid={`delete-${x.kind}-${x.id}`} onClick={() => setDlg({ k: "delete", x })}>{t("projects.subDelete.button")}</Button>
          {!CLOSED.includes(x.status) && <Button variant="ghost" className="h-8 px-2" data-testid={`edit-${x.kind}-${x.id}`} onClick={() => setDlg({ k: "edit", x })}>{t("projects.structure.edit")}</Button>}
          {!CLOSED.includes(x.status) && <><Button variant="ghost" className="h-8 px-2" data-testid={`complete-${x.kind}-${x.id}`} onClick={() => setDlg({ k: "close", x, action: "complete" })}>{t("projects.scopeAction.complete")}</Button>
            <Button variant="ghost" className="h-8 px-2" data-testid={`cancel-${x.kind}-${x.id}`} onClick={() => setDlg({ k: "close", x, action: "cancel" })}>{t("projects.scopeAction.cancel")}</Button></>}
          {CLOSED.includes(x.status) && <Button variant="ghost" className="h-8 px-2" data-testid={`reopen-${x.kind}-${x.id}`} onClick={() => setDlg({ k: "close", x, action: "reopen" })}>{t("projects.scopeAction.reopen")}</Button>}
        </span>
      )}
    </li>
  );
  return (
    <div className="grid gap-3" data-testid="structure-panel">
      <p className="text-xs text-foreground-muted">{t("projects.structure.oneLevel")}</p>
      {!data || data.subprojects.length === 0 ? <p className="text-sm text-foreground-muted">{t("projects.structure.none")}</p> : (
        <div className="grid gap-3">
          {data.subprojects.map((s) => (
            <div key={s.id} className="rounded-xl border border-border bg-surface p-3">
              <ul className="grid gap-2">{row({ kind: "subproject", id: s.id, name: nm(s), status: s.status }, s.code, canSub(s.id))}</ul>
            </div>
          ))}
        </div>
      )}
      {ab.manage_structure && m?.project && (
        <div className="flex flex-wrap gap-2">
          <Button data-testid="add-subproject" onClick={() => setDlg({ k: "new" })}>{t("projects.structure.addSub")}</Button>
        </div>
      )}
      {dlg?.k === "new" && <NewDialog id={id} onClose={() => setDlg(null)} onDone={() => done("projects.notice.subSaved")} />}
      {dlg?.k === "edit" && <EditDialog id={id} x={dlg.x} data={data} onClose={() => setDlg(null)} onDone={() => done("projects.notice.subSaved")} />}
      {dlg?.k === "close" && <ScopeDialog id={id} x={dlg.x} action={dlg.action} onClose={() => setDlg(null)} onDone={() => done("projects.notice.statusChanged")} />}
      {dlg?.k === "delete" && <DeleteSubDialog id={id} x={dlg.x} onClose={() => setDlg(null)} onDone={() => done("projects.notice.subDeleted")} />}
    </div>
  );
}

function NewDialog({ id, onClose, onDone }: { id: number; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const [code, setCode] = useState(""); const [name, setName] = useState(""); const [nameAr, setNameAr] = useState(""); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    const r = await pCall("POST", `/${id}/subprojects`, { code, name, ...(nameAr.trim() ? { name_ar: nameAr } : {}) });
    setBusy(false);
    if (r.ok) onDone(); else setErr(pErrorKey(r));
  };
  return (
    <Modal open title={t("projects.structure.addSub")} onClose={onClose} pending={busy} dirty
      footer={<><Button variant="ghost" data-modal-cancel onClick={onClose}>{t("projects.cancelBtn")}</Button><Button loading={busy} disabled={!code.trim() || !name.trim()} onClick={go} data-testid="structure-save">{t("projects.save")}</Button></>}>
      <div className="grid gap-3">{err && <Alert message={t(err)} />}
        <TextField id="sn-code" label={t("projects.structure.code")} value={code} onChange={setCode} maxLength={50} />
        <TextField id="sn-name" label={t("projects.structure.name")} value={name} onChange={setName} maxLength={255} />
        <TextField id="sn-name-ar" label={t("projects.structure.nameAr")} value={nameAr} onChange={setNameAr} maxLength={255} />
      </div>
    </Modal>
  );
}

function EditDialog({ id, x, data, onClose, onDone }: { id: number; x: Target; data: Struct | null; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const src = x.kind === "subproject" ? data?.subprojects.find((s) => s.id === x.id) : data?.phases.find((s) => s.id === x.id);
  const [name, setName] = useState(src?.name ?? x.name); const [nameAr, setNameAr] = useState(src?.name_ar ?? ""); const [status, setStatus] = useState(x.status); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    const r = await pCall("PUT", `/${id}/${x.kind === "subproject" ? "subprojects" : "phases"}/${x.id}`, { name, name_ar: nameAr.trim() || null, status });
    setBusy(false);
    if (r.ok) onDone(); else setErr(pErrorKey(r));
  };
  return (
    <Modal open title={t("projects.structure.edit")} onClose={onClose} pending={busy} dirty
      footer={<><Button variant="ghost" data-modal-cancel onClick={onClose}>{t("projects.cancelBtn")}</Button><Button loading={busy} disabled={!name.trim()} onClick={go} data-testid="structure-edit-save">{t("projects.save")}</Button></>}>
      <div className="grid gap-3">{err && <Alert message={t(err)} />}
        <TextField id="se-name" label={t("projects.structure.name")} value={name} onChange={setName} maxLength={255} />
        <TextField id="se-name-ar" label={t("projects.structure.nameAr")} value={nameAr} onChange={setNameAr} maxLength={255} />
        <SelectField id="se-status" label={t("projects.structure.status")} value={status} onChange={setStatus} options={["planned", "active", "on_hold"].map((s) => ({ value: s, label: t(`projects.scopeStatus.${s}`) }))} />
        <p className="text-xs text-foreground-muted">{t("projects.structure.closeHint")}</p>
      </div>
    </Modal>
  );
}

interface Plan { version: string; ending_assignment_ids: number[]; cancelling_assignment_ids: number[]; child_phase_ids: number[]; inherited_preserved: number; restorable: number[]; ineligible: number[] }
function ScopeDialog({ id, x, action, onClose, onDone }: { id: number; x: Target; action: string; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const [plan, setPlan] = useState<Plan | null>(null); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState(""); const [restore, setRestore] = useState<number[]>([]);
  const base = `/${id}/scopes/${x.kind}/${x.id}/transitions`;
  const load = useCallback(() => pCall("POST", `${base}/preview`, { action }).then((r) => { if (r.ok) { setPlan((r.data as { data: Plan }).data); } else setErr(pErrorKey(r)); }), [base, action]);
  useEffect(() => { void load(); }, [load]);
  const go = async () => {
    if (!plan) return;
    setBusy(true); setErr(null);
    const r = await pCall("POST", `${base}/confirm`, { action, version: plan.version, confirm: true, ...(reason.trim() ? { reason } : {}), ...(action === "reopen" ? { restore_assignment_ids: restore } : {}) });
    setBusy(false);
    if (r.ok) { onDone(); return; }
    if (r.code === "preview_stale") { setPlan(null); setErr("projects.transition.stale"); void load(); return; }
    setErr(pErrorKey(r));
  };
  return (
    <Modal open title={t("projects.scopeDialog.title", { action: t(`projects.scopeAction.${action}`), name: x.name })} onClose={onClose} pending={busy}
      footer={<><Button variant="ghost" data-modal-cancel onClick={onClose}>{t("projects.cancelBtn")}</Button><Button loading={busy} disabled={!plan} onClick={go} data-testid="scope-confirm">{t("projects.transition.confirm")}</Button></>}>
      <div className="grid gap-3" data-testid="scope-dialog">
        {err && <Alert message={t(err)} />}
        {plan && (<>
          {action !== "reopen" && <>
            <p className="text-sm">{t("projects.scopeDialog.ends", { n: plan.ending_assignment_ids.length })}</p>
            <p className="text-sm">{t("projects.scopeDialog.cancels", { n: plan.cancelling_assignment_ids.length })}</p>
                        <p className="text-xs text-foreground-muted">{t("projects.scopeDialog.inherited", { n: plan.inherited_preserved })}</p>
          </>}
          {action === "reopen" && <>
            <p className="text-sm">{plan.restorable.length > 0 ? t("projects.transition.restore") : t("projects.transition.restoreNone")}</p>
            {plan.restorable.map((rid) => <label key={rid} className="flex items-center gap-2 text-sm"><input type="checkbox" data-testid={`restore-${rid}`} checked={restore.includes(rid)} onChange={(e) => setRestore((s) => e.target.checked ? [...s, rid] : s.filter((y) => y !== rid))} />#{rid}</label>)}
            {plan.ineligible.length > 0 && <p className="text-xs text-foreground-muted">{t("projects.transition.ineligible", { n: plan.ineligible.length })}</p>}
          </>}
          <TextField id="sc-reason" label={t("projects.transition.reason")} value={reason} onChange={setReason} maxLength={500} />
        </>)}
      </div>
    </Modal>
  );
}

function DeleteSubDialog({ id, x, onClose, onDone }: { id: number; x: Target; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const [err, setErr] = useState<string | null>(null); const [why, setWhy] = useState<string[]>([]); const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true); setErr(null); setWhy([]);
    const r = await pCall("DELETE", `/${id}/subprojects/${x.id}`);
    setBusy(false);
    if (r.ok) { onDone(); return; }
    setErr(r.code === "scope_in_use" ? "projects.subDelete.blockedTitle" : pErrorKey(r));
    setWhy((r.blockers ?? []).filter((b) => b === "has_assignments" || b === "has_history"));
  };
  return (
    <Modal open title={t("projects.subDelete.title")} onClose={onClose} pending={busy}
      footer={<><Button variant="ghost" data-modal-cancel onClick={onClose}>{t("projects.cancelBtn")}</Button><Button loading={busy} disabled={why.length > 0} onClick={go} data-testid="subproject-delete-confirm">{t("projects.subDelete.confirm")}</Button></>}>
      <div className="grid gap-3" data-testid="subproject-delete-dialog">
        {err && <Alert message={t(err)} />}
        {why.length > 0 && <ul className="list-disc ps-5 text-sm" data-testid="subproject-delete-blockers">{why.map((b) => <li key={b}>{t(`projects.subBlockers.${b}`)}</li>)}</ul>}
        <p className="text-sm">{t("projects.subDelete.body", { name: x.name })}</p>
      </div>
    </Modal>
  );
}
