"use client";

import { useEffect, useState } from "react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { SelectField, TextAreaField, TextField } from "@/components/ui/form-controls";
import { useI18n } from "@/lib/i18n/client";
import { pCall, pErrorKey, type TeamRow } from "@/lib/projects/client";

export type RowMode = "correct" | "replace" | "void";

/** Correction (the record was wrong, reason required) and replacement (operational hand-over from a date) are separate actions; neither rewrites history. */
export function RowDialog({ id, row, mode, onClose, onDone }: { id: number; row: TeamRow; mode: RowMode; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const [reason, setReason] = useState(""); const [start, setStart] = useState(row.starts_on); const [end, setEnd] = useState(row.ends_on ?? "");
  const [eff, setEff] = useState(""); const [q, setQ] = useState(""); const [found, setFound] = useState<{ id: number; name: string; department: string | null }[]>([]); const [emp, setEmp] = useState("");
  const [err, setErr] = useState<string | null>(null); const [fe, setFe] = useState<Record<string, string[]>>({}); const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (mode !== "replace") return;
    const h = setTimeout(() => { if (q.trim().length < 2) { setFound([]); return; } pCall("GET", `/${id}/eligible-employees?q=${encodeURIComponent(q.trim())}`).then((r) => { if (r.ok) setFound((r.data as { data: typeof found }).data ?? []); }); }, 250);
    return () => clearTimeout(h);
  }, [q, id, mode]);
  const go = async () => {
    setBusy(true); setErr(null); setFe({});
    const body = mode === "correct" ? { reason, starts_on: start, ends_on: end || null }
      : mode === "void" ? { reason }
      : { employee_id: Number(emp), ...(eff ? { effective_on: eff } : {}), ...(reason.trim() ? { reason } : {}) };
    const r = await pCall("POST", `/${id}/assignments/${row.id}/${mode === "void" ? "void" : mode}`, body);
    setBusy(false);
    if (r.ok) { onDone(); return; }
    setErr(pErrorKey(r)); setFe(r.errors);
  };
  const first = (k: string) => Object.entries(fe).find(([key]) => key.endsWith(k))?.[1]?.[0] ?? null;
  const needReason = mode !== "replace";
  return (
    <Modal open title={t(`projects.row.${mode}Title`)} onClose={onClose} pending={busy} dirty
      footer={<><Button variant="ghost" data-modal-cancel onClick={onClose}>{t("projects.cancelBtn")}</Button><Button loading={busy} disabled={(needReason && reason.trim().length < 3) || (mode === "replace" && !emp)} onClick={go} data-testid={`row-${mode}-submit`}>{t(`projects.row.${mode}Submit`)}</Button></>}>
      <div className="grid gap-3" data-testid={`row-${mode}-dialog`}>
        {err && <Alert message={t(err)} />}
        <p className="text-sm">{row.employee.name}</p>
        <p className="text-xs text-foreground-muted">{t(`projects.row.${mode}Hint`)}</p>
        {mode === "correct" && <><TextField id="rc-start" type="date" label={t("projects.assign.start")} value={start} onChange={setStart} error={first("starts_on")} /><TextField id="rc-end" type="date" label={t("projects.assign.end")} value={end} onChange={setEnd} error={first("ends_on")} /></>}
        {mode === "replace" && <>
          <TextField id="rp-q" label={t("projects.assign.employeeSearch")} value={q} onChange={setQ} maxLength={100} error={first("employee_id")} />
          <SelectField id="rp-emp" label={t("projects.assign.pick")} value={emp} onChange={setEmp} options={[{ value: "", label: "-" }, ...found.map((f) => ({ value: String(f.id), label: `${f.name}${f.department ? ` (${f.department})` : ""}` }))]} />
          <TextField id="rp-eff" type="date" label={t("projects.row.effective")} value={eff} onChange={setEff} error={first("effective_on")} />
        </>}
        <TextAreaField id="rw-reason" label={t("projects.transition.reason")} value={reason} onChange={setReason} maxLength={500} />
      </div>
    </Modal>
  );
}
