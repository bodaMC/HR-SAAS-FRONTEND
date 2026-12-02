"use client";
/**
 * Shared Phase 4.1.C pieces: status pill, approval timeline, load hook and small feedback boxes.
 *
 * The pill and timeline are presentation only. Whether a control is offered is always the backend's `actions`
 * answer, never a local guess.
 */
import { useEffect, useState, type ReactNode } from "react";
import { useI18n } from "@/lib/i18n/client";
import { Alert } from "@/components/ui/alert";
import { apCall, STATUS_KEY, SOURCE_KEY } from "@/lib/approvals/client";
import { employeeName, type Workflow } from "@/lib/approvals/types";

export function Pill({ status }: { status: string }) {
  const { t } = useI18n();
  const tone =
    status === "approved"
      ? "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300"
      : status === "rejected"
        ? "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300"
        : status === "pending"
          ? "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300"
          : "bg-surface-muted text-foreground-muted";
  return (
    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${tone}`} data-status={status}>
      {t(STATUS_KEY(status))}
    </span>
  );
}

/** "1 day" / "3 days", "1 hour" / "2 hours", localized. */
export function amount(n: number | undefined, unit: "days" | "hours", t: (k: string) => string): string {
  const value = typeof n === "number" && Number.isFinite(n) ? n : 0;
  return `${value} ${t(value === 1 ? `approvals.common.${unit.slice(0, -1)}` : `approvals.common.${unit}`)}`;
}

export function ErrBox({ k }: { k: string | null }) {
  const { t } = useI18n();
  return k ? <Alert message={t(k)} /> : null;
}

export function OkBox({ k, testid }: { k: string | null; testid?: string }) {
  const { t } = useI18n();
  if (!k) return null;
  return (
    <p className="rounded-lg border border-green-300 bg-green-50 px-3 py-2 text-sm text-green-900 dark:border-green-800 dark:bg-green-900/30 dark:text-green-200" role="status" data-testid={testid}>
      {t(k)}
    </p>
  );
}

export function Card({ title, children, testid }: { title?: string; children: ReactNode; testid?: string }) {
  return (
    <section className="rounded-xl border border-border bg-surface p-4" data-testid={testid}>
      {title ? <h2 className="mb-3 text-sm font-semibold text-foreground">{title}</h2> : null}
      {children}
    </section>
  );
}

/** Loads one read path; `tick` re-runs it after a mutation. */
export function useLoad<T>(path: string | null, tick: number) {
  const [state, setState] = useState<{ path: string | null; data: T | null; failed: string | null }>({ path: null, data: null, failed: null });
  useEffect(() => {
    if (path === null) return;
    let live = true;
    apCall("GET", path).then((r) => {
      if (!live) return;
      if (r.ok) {
        setState({ path, data: (r.data as T) ?? null, failed: null });
      } else {
        setState({ path, data: null, failed: "approvals.err.unavailable" });
      }
    });
    return () => {
      live = false;
    };
  }, [path, tick]);
  return { data: path !== null && state.path === path ? state.data : null, failed: path !== null && state.path === path ? state.failed : null };
}

export function Timeline({ workflow, testid }: { workflow: Workflow | null | undefined; testid?: string }) {
  const { t } = useI18n();
  if (!workflow) return null;
  const steps = workflow.steps ?? [];
  if (steps.length === 0) return <p className="text-sm text-foreground-muted">{t("approvals.timeline.noSteps")}</p>;
  return (
    <ol className="grid gap-2" data-testid={testid}>
      {steps.map((step) => {
        const current = workflow.status === "pending" && step.step_order === workflow.current_step_order;
        return (
          <li
            key={step.id}
            className={`rounded-lg border p-3 text-sm ${current ? "border-brand-accent bg-surface-muted" : "border-border"}`}
            data-testid={testid ? `${testid}-step-${step.step_order}` : undefined}
            data-current={current ? "true" : undefined}
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-foreground">
                {t("approvals.common.step")} {step.step_order}
              </span>
              <span className="text-foreground-muted">{t(SOURCE_KEY(step.role_type))}</span>
              <Pill status={step.status} />
            </div>
            <div className="mt-1 text-foreground">
              {step.approver_employee ? employeeName(step.approver_employee) : t("approvals.timeline.waiting")}
            </div>
            {step.actioned_by ? (
              <div className="mt-1 text-xs text-foreground-muted">
                {t("approvalCenter.decidedBy")}: {step.actioned_by.name}
                {step.actioned_at ? ` · ${step.actioned_at.slice(0, 10)}` : ""}
              </div>
            ) : null}
            {step.comments ? <div className="mt-1 text-xs text-foreground-muted">{step.comments}</div> : null}
          </li>
        );
      })}
    </ol>
  );
}
