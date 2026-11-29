"use client";

import { useState } from "react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { TextAreaField, TextField } from "@/components/ui/form-controls";
import { useI18n } from "@/lib/i18n/client";
import { pCall, pErrorKey, type ProjectBrief } from "@/lib/projects/client";

type D = ProjectBrief & { description: string | null; notes?: string | null; project_type: string | null; location: string | null };

/** Project master data edit. Status and staffing are never changed here; they have their own previewed actions. */
export function ProjectEditDialog({ d, onClose, onDone }: { d: D; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const [v, setV] = useState({ name: d.name, name_ar: d.name_ar ?? "", client: d.client ?? "", project_type: d.project_type ?? "", location: d.location ?? "", description: d.description ?? "", notes: d.notes ?? "", start_date: d.start_date ?? "", end_date: d.end_date ?? "" });
  const [err, setErr] = useState<string | null>(null); const [fe, setFe] = useState<Record<string, string[]>>({}); const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof v) => (x: string) => setV((s) => ({ ...s, [k]: x }));
  const first = (k: string) => fe[k]?.[0] ?? null;
  const go = async () => {
    setBusy(true); setErr(null); setFe({});
    const body = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === "name" ? x : x.trim() === "" ? null : x]));
    const r = await pCall("PUT", `/${d.id}`, body);
    setBusy(false);
    if (r.ok) { onDone(); return; }
    setErr(pErrorKey(r)); setFe(r.errors);
  };
  return (
    <Modal open title={t("projects.edit.title")} onClose={onClose} pending={busy} dirty
      footer={<><Button variant="ghost" data-modal-cancel onClick={onClose}>{t("projects.cancelBtn")}</Button><Button loading={busy} disabled={!v.name.trim()} onClick={go} data-testid="project-edit-save">{t("projects.save")}</Button></>}>
      <div className="grid gap-3" data-testid="project-edit-dialog">
        {err && <Alert message={t(err)} />}
        <TextField id="pe-name" label={t("projects.fields.name")} value={v.name} onChange={set("name")} maxLength={255} error={first("name")} />
        <TextField id="pe-name-ar" label={t("projects.fields.name_ar")} value={v.name_ar} onChange={set("name_ar")} maxLength={255} error={first("name_ar")} />
        <TextField id="pe-client" label={t("projects.fields.client")} value={v.client} onChange={set("client")} maxLength={255} />
        <TextField id="pe-type" label={t("projects.fields.project_type")} value={v.project_type} onChange={set("project_type")} maxLength={100} />
        <TextField id="pe-location" label={t("projects.fields.location")} value={v.location} onChange={set("location")} maxLength={255} />
        <div className="grid gap-2 sm:grid-cols-2">
          <TextField id="pe-start" type="date" label={t("projects.fields.start_date")} value={v.start_date} onChange={set("start_date")} error={first("start_date")} />
          <TextField id="pe-end" type="date" label={t("projects.fields.end_date")} value={v.end_date} onChange={set("end_date")} error={first("end_date")} />
        </div>
        <TextAreaField id="pe-desc" label={t("projects.fields.description")} value={v.description} onChange={set("description")} maxLength={2000} />
        <TextAreaField id="pe-notes" label={t("projects.fields.notes")} value={v.notes} onChange={set("notes")} maxLength={2000} />
      </div>
    </Modal>
  );
}
