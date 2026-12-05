"use client";
/**
 * R3 / UAT-21 (agreed administrative lifecycle): repair for a workflow that is stuck.
 *
 * Reassigning the current step already existed on the request screen. This panel adds the other half an administrator
 * needs when a workflow cannot move: a read-only inspection of where it stands and who holds it, and a terminate action
 * that records a reason. Terminate never deletes anything: the backend cancels the request through the same transition
 * the cancel button uses, marks pending steps skipped and writes an audit entry.
 */
import { useState } from "react";
import { apCall, apErrorKey } from "@/lib/approvals/client";
import { useI18n } from "@/lib/i18n/client";
import { Pill } from "./shared";

interface DiagnosticStep {
  step_order: number;
  role_type: string;
  status: string;
  approver_employee_id: number | null;
  actioned_at: string | null;
  skipped_reason: string | null;
}

interface Diagnostic {
  id: number;
  status: string;
  current_step_order: number | null;
  total_steps: number;
  steps: DiagnosticStep[];
  current_step: DiagnosticStep | null;
}

const FINISHED = ["approved", "rejected", "cancelled", "terminated"];

export function WorkflowRepair({ workflowId }: { workflowId: number }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [diag, setDiag] = useState<Diagnostic | null>(null);
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const inspect = async () => {
    setError(null);
    setBusy(true);
    const r = await apCall("GET", `approval-workflows/${workflowId}/diagnostic`);
    setBusy(false);
    if (!r.ok) {
      setError(apErrorKey(r));
      return;
    }
    setDiag((r.data as { data: Diagnostic }).data);
  };

  const terminate = async () => {
    setError(null);
    setBusy(true);
    const r = await apCall("POST", `approval-workflows/${workflowId}/terminate`, { reason: reason.trim(), confirm: true });
    setBusy(false);
    if (!r.ok) {
      setError(apErrorKey(r));
      return;
    }
    const body = (r.data as { data: { status: string; request_status: string } }).data;
    setDone(body.status);
    setReason("");
    setConfirmed(false);
    await inspect();
  };

  if (!open) {
    return (
      <section className="rounded-xl border border-border bg-surface p-3" data-testid="workflow-repair">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-sm font-semibold text-foreground">{t("workflowRepair.title")}</p>
            <p className="text-xs text-muted">{t("workflowRepair.hint")}</p>
          </div>
          <button
            type="button"
            className="rounded-lg border border-border px-3 py-1.5 text-sm"
            onClick={() => { setOpen(true); void inspect(); }}
          >
            {t("workflowRepair.inspect")}
          </button>
        </div>
      </section>
    );
  }

  const finished = diag ? FINISHED.includes(diag.status) : false;
  const canTerminate = !finished && reason.trim().length >= 5 && confirmed && !busy;

  return (
    <section className="rounded-xl border border-border bg-surface p-3" data-testid="workflow-repair">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-foreground">{t("workflowRepair.title")}</p>
        <div className="flex gap-2">
          <button type="button" className="rounded-lg border border-border px-3 py-1.5 text-sm" onClick={() => void inspect()} disabled={busy}>
            {t("workflowRepair.refresh")}
          </button>
          <button type="button" className="rounded-lg border border-border px-3 py-1.5 text-sm" onClick={() => setOpen(false)}>
            {t("workflowRepair.close")}
          </button>
        </div>
      </div>

      {diag ? (
        <div className="mt-3 space-y-2" data-testid="workflow-repair-diagnostic">
          <p className="text-sm">
            {t("workflowRepair.status")}: <Pill status={diag.status} />
            {" · "}
            {t("workflowRepair.step")} {diag.current_step_order ?? "-"} / {diag.total_steps}
          </p>
          <p className="text-xs text-muted">
            {t("workflowRepair.holder")}: {diag.current_step?.approver_employee_id ?? t("workflowRepair.none")}
          </p>
          <ul className="space-y-1">
            {diag.steps.map((step) => (
              <li key={step.step_order} className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold">#{step.step_order}</span>
                <span>{step.role_type}</span>
                <Pill status={step.status} />
                {step.approver_employee_id ? <span className="text-muted">{t("workflowRepair.employee")} {step.approver_employee_id}</span> : null}
                {step.skipped_reason ? <span className="text-muted">{step.skipped_reason}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {done ? <p className="mt-2 text-sm" role="status" data-testid="workflow-repair-done">{t("workflowRepair.terminated")}</p> : null}
      {error ? <p className="mt-2 text-sm text-danger" role="alert">{error}</p> : null}

      {finished ? (
        <p className="mt-3 text-xs text-muted">{t("workflowRepair.alreadyFinished")}</p>
      ) : (
        <div className="mt-3 space-y-2">
          <label className="block text-xs font-semibold text-foreground" htmlFor="workflow-repair-reason">
            {t("workflowRepair.reason")}
          </label>
          <textarea
            id="workflow-repair-reason"
            className="w-full rounded-lg border border-border bg-surface p-2 text-sm"
            rows={2}
            value={reason}
            maxLength={1000}
            onChange={(event) => setReason(event.target.value)}
          />
          <p className="text-xs text-muted">{t("workflowRepair.reasonHint")}</p>
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
            {t("workflowRepair.confirm")}
          </label>
          <button
            type="button"
            className="rounded-lg border border-danger px-3 py-1.5 text-sm text-danger disabled:opacity-50"
            disabled={!canTerminate}
            onClick={() => void terminate()}
          >
            {t("workflowRepair.terminate")}
          </button>
        </div>
      )}
    </section>
  );
}
