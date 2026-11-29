"use client";

import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n/client";
import { localName, pCall } from "@/lib/projects/client";

interface Impact { ending: number; cancelling: number; projects_count: number; vacated_main_manager: number; hidden_projects: number; reactivation_restores: boolean; projects: { project_id: number; code: string; name: string; name_ar: string | null; ending: number; cancelling: number; main_manager: boolean }[] }

/** Shown before termination or deletion: which project assignments end or are cancelled, atomically with the employee change. Reactivation never restores them. Renders nothing for a caller who may not see it. */
export function ProjectImpact({ employeeId, action, date, onReady }: { employeeId: number; action: "terminate" | "delete"; date?: string; onReady?: (key: string) => void }) {
  const { t, locale } = useI18n();
  const [d, setD] = useState<Impact | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    pCall("GET", `/employee/${employeeId}/impact?action=${action}${date ? `&date=${encodeURIComponent(date)}` : ""}`).then((r) => {
      if (!live) return;
      const impact = (r.data as { data?: Impact } | null)?.data;
      if (!r.ok || !impact || !Number.isInteger(impact.ending) || !Number.isInteger(impact.cancelling) || !Array.isArray(impact.projects)) {
        setFailed(true);
        return;
      }
      setD(impact);
      onReady?.(`${employeeId}:${date ?? ""}`);
    });
    return () => { live = false; };
  }, [employeeId, action, date, attempt, onReady]);
  if (!d && action === "terminate") {
    if (failed) return <div role="alert">{t("projects.impact.failed")} <button type="button" onClick={() => {
      setFailed(false);
      setAttempt((n) => n + 1);
    }}>{t("projects.impact.retry")}</button></div>;
    return <p role="status">{t("projects.impact.loading")}</p>;
  }
  if (!d || d.ending + d.cancelling === 0) return null;
  return (
    <div className="mt-3 rounded-lg border border-border bg-surface-muted p-3 text-sm" data-testid="project-impact">
      <p className="font-medium">{t("projects.impact.title", { n: d.ending + d.cancelling })}</p>
      <p className="text-xs text-foreground-muted">{t("projects.impact.detail", { ending: d.ending, cancelling: d.cancelling })}</p>
      {d.vacated_main_manager > 0 && <p className="text-xs text-foreground-muted" data-testid="project-impact-main">{t("projects.impact.mainManager", { n: d.vacated_main_manager })}</p>}
      <ul className="mt-1 grid gap-0.5 text-xs">{d.projects.map((p) => <li key={p.project_id}><span dir="ltr">{p.code}</span> {localName(locale, p.name, p.name_ar)}</li>)}</ul>
      {d.hidden_projects > 0 && <p className="text-xs text-foreground-muted">{t("projects.impact.hidden", { n: d.hidden_projects })}</p>}
      <p className="mt-1 text-xs text-foreground-muted">{t("projects.impact.noRestore")}</p>
    </div>
  );
}
