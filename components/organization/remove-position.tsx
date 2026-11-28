"use client";

/* UAT-02: dependency-aware Delete Position. Loads what the removal would touch, asks for a decision on every current or scheduled assignment
 * (void a mistake, end a legitimate one, or move the employee) and for the child positions (new parent or top level), then sends ONE request.
 * Nothing is decided for the administrator and nothing is deleted from the browser: the server applies it atomically. */
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { SelectField, TextAreaField } from "@/components/ui/form-controls";
import { useI18n } from "@/lib/i18n/client";
import { formatDate } from "@/lib/i18n/format";
import { descendantIds } from "@/lib/org/layout";
import { orgCall, orgErrorKey, ORG_ERROR_CODES, reasonValid, REASON_MAX } from "@/lib/org/client";
import { positionLabel, type OrgChart } from "@/lib/org/types";

interface PreviewAssignment { assignment_id: number; employee_name: string | null; employee_number: string | null; type: string; status: string; starts_on: string; ends_on: string | null; own_record: boolean; actions: string[] }
interface Preview {
  position: { id: number; code: string; title: string; status: string };
  mode: "unused" | "cancelled_only" | "history" | "current" | "children_only"; removal: "delete" | "tombstone";
  live_assignments: PreviewAssignment[]; closed_assignments: number; cancelled_assignments: number; has_reporting_history: boolean;
  children: { id: number; code: string; title: string; status: string }[];
}

export function RemovePosition({ row, chart, onClose, onDone }: { row: { id: number; code: string; title: string }; chart: OrgChart; onClose: () => void; onDone: (m: string) => void }) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [pv, setPv] = useState<Preview | null>(null);
  const [failed, setFailed] = useState(false);
  const [decision, setDecision] = useState<Record<number, { action: string; target: string }>>({});
  const [childParent, setChildParent] = useState("");
  const [reason, setReason] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [local, setLocal] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  useEffect(() => {
    let live = true;
    orgCall("GET", `/api/organization/positions/${row.id}/removal-preview`).then((r) => {
      if (!live) return;
      const d = (r.data as { data?: Preview } | null)?.data;
      if (r.ok && d && Array.isArray(d.live_assignments)) setPv(d); else setFailed(true);
    });
    return () => { live = false; };
  }, [row.id]);
  const blocked = useMemo(() => descendantIds(chart.positions, row.id), [chart.positions, row.id]);
  const targets = chart.positions.filter((n) => n.status === "active" && n.id !== row.id);
  const parentOptions = targets.filter((n) => !blocked.has(n.id));
  const moveOptions = targets.filter((n) => n.kind === "position");
  const lbl = (n: { title: string; title_en?: string | null; title_ar?: string | null; code: string }) => `${positionLabel(n, locale)} (${n.code})`;

  const submit = async () => {
    if (!pv || pending) return;
    if (!reasonValid(reason)) { setLocal(t("org.errors.reason")); return; }
    for (const a of pv.live_assignments) {
      const d = decision[a.assignment_id];
      if (!d?.action) { setLocal(t("org.remove.decideAll")); return; }
      if (d.action === "move" && !d.target) { setLocal(t("org.remove.chooseTarget")); return; }
    }
    if (pv.children.length > 0 && childParent === "") { setLocal(t("org.remove.chooseParent")); return; }
    if (!confirm) { setLocal(t("org.correction.confirmRequired")); return; }
    setLocal(null); setErr(null); setPending(true);
    const body: Record<string, unknown> = { confirm: true, ...(reason.trim() ? { reason: reason.trim() } : {}) };
    if (pv.live_assignments.length > 0) {
      body.resolutions = pv.live_assignments.map((a) => ({ assignment_id: a.assignment_id, action: decision[a.assignment_id].action, ...(decision[a.assignment_id].action === "move" ? { target_position_id: Number(decision[a.assignment_id].target) } : {}) }));
    }
    if (pv.children.length > 0) body.children = { parent_id: childParent === "root" ? null : Number(childParent) };
    const r = await orgCall("POST", `/api/organization/positions/${row.id}/delete`, body);
    setPending(false);
    if (r.ok) {
      const mode = (r.data as { data?: { mode?: string } } | null)?.data?.mode;
      onDone(t(mode === "removed" ? "org.remove.doneRemoved" : "org.remove.doneDeleted"));
      router.refresh();
      return;
    }
    setErr(t(r.status === 422 && !r.code ? "forms.validation" : orgErrorKey(r, ORG_ERROR_CODES)));
  };

  const modeText = pv ? t(`org.remove.mode_${pv.mode}`) : "";
  return (
    <Modal open title={t("org.remove.title", { position: row.title })} onClose={onClose}
      footer={<div className="flex justify-end gap-2"><Button type="button" variant="ghost" data-modal-cancel onClick={onClose}>{t("forms.cancel")}</Button>
        <Button type="button" onClick={submit} loading={pending} disabled={!pv} data-testid="delete-submit">{t("org.remove.submit")}</Button></div>}>
      <div className="space-y-3" data-testid="delete-form">
        {failed ? <Alert message={t("forms.unavailable")} /> : !pv ? <p className="text-sm text-foreground-muted">{t("org.panel.loading")}</p> : (
          <>
            <p className="text-sm text-foreground" data-testid="remove-mode" data-mode={pv.mode}>{modeText}</p>
            <p className="text-xs text-foreground-muted">{t(pv.removal === "delete" ? "org.remove.willErase" : "org.remove.willTombstone")}</p>
            {pv.live_assignments.length > 0 ? (
              <section data-testid="remove-assignments" className="space-y-2">
                <h3 className="text-sm font-semibold text-foreground">{t("org.remove.assignments")}</h3>
                {pv.live_assignments.map((a) => {
                  const d = decision[a.assignment_id] ?? { action: "", target: "" };
                  return (
                    <div key={a.assignment_id} data-testid={`remove-assignment-${a.assignment_id}`} className="rounded-lg border border-border p-2">
                      <p className="text-sm font-medium text-foreground" dir="auto">{a.employee_name} · {t(`org.type.${a.type}`)} · {t(`org.conflict.status_${a.status === "scheduled" ? "scheduled" : "active"}`)}</p>
                      <p className="text-xs text-foreground-muted">{formatDate(locale, a.starts_on)} → {a.ends_on ? formatDate(locale, a.ends_on) : t("org.details.open")}</p>
                      <SelectField id={`rm-act-${a.assignment_id}`} label={t("org.remove.decision")} value={d.action} onChange={(v) => setDecision({ ...decision, [a.assignment_id]: { action: v, target: "" } })}
                        options={[{ value: "", label: t("org.remove.choose") }, ...a.actions.map((x) => ({ value: x, label: t(`org.remove.action_${x}`) }))]} />
                      {d.action ? <p className="mt-1 text-xs text-foreground-muted">{t(`org.remove.help_${d.action}`)}</p> : null}
                      {d.action === "move" ? (
                        <SelectField id={`rm-target-${a.assignment_id}`} label={t("org.remove.moveTo")} value={d.target} onChange={(v) => setDecision({ ...decision, [a.assignment_id]: { action: "move", target: v } })}
                          options={[{ value: "", label: t("org.remove.chooseTarget") }, ...moveOptions.map((n) => ({ value: String(n.id), label: lbl(n) }))]} />
                      ) : null}
                    </div>
                  );
                })}
              </section>
            ) : null}
            {pv.children.length > 0 ? (
              <section data-testid="remove-children" className="space-y-2">
                <h3 className="text-sm font-semibold text-foreground">{t("org.remove.children", { count: pv.children.length })}</h3>
                <ul className="list-disc ps-5 text-sm text-foreground" dir="auto">{pv.children.map((c) => <li key={c.id}>{c.title} ({c.code})</li>)}</ul>
                <SelectField id="rm-parent" label={t("org.remove.newParent")} value={childParent} onChange={setChildParent}
                  options={[{ value: "", label: t("org.panel.chooseParent") }, { value: "root", label: t("org.reparent.topLevel") }, ...parentOptions.map((n) => ({ value: String(n.id), label: lbl(n) }))]} />
              </section>
            ) : null}
            {pv.closed_assignments + pv.cancelled_assignments > 0 || pv.has_reporting_history ? <p className="text-xs text-foreground-muted" data-testid="remove-history-note">{t("org.remove.historyKept", { closed: pv.closed_assignments, cancelled: pv.cancelled_assignments })}</p> : null}
            <TextAreaField id="ra-reason" label={`${t("org.reason")} (${t("org.optional")})`} value={reason} onChange={setReason} maxLength={REASON_MAX} />
            <label className="flex items-start gap-2 text-sm"><input id="ra-confirm" type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} className="mt-1" /><span>{t("org.remove.confirm")}</span></label>
          </>
        )}
        {local ?? err ? <div data-testid="delete-error"><Alert message={(local ?? err)!} /></div> : null}
      </div>
    </Modal>
  );
}
