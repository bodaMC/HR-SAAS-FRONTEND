"use client";

import Link from "next/link";
import { useI18n } from "@/lib/i18n/client";
import { formatDate } from "@/lib/i18n/format";
import { positionLabel, type OrgAssignmentRow, type OrgResponsibility } from "@/lib/org/types";

/** "Organizational Responsibilities": read-only list of the employee's current and scheduled positions with the reporting position and its holder. */
export function ResponsibilitiesSection({ items, history, canManage, unavailable, testId = "org-responsibilities" }: {
  items: OrgResponsibility[] | null; history?: OrgAssignmentRow[]; canManage?: boolean; unavailable?: boolean; testId?: string;
}) {
  const { t, locale } = useI18n();
  return (
    <section className="mt-6 rounded-xl border border-border bg-surface p-5" data-testid={testId}>
      <h2 className="text-xs font-semibold tracking-wider text-foreground-muted uppercase">{t("org.resp.title")}</h2>
      <p className="mt-1 text-xs text-foreground-muted">{t("org.resp.note")}</p>
      {unavailable || items === null ? (
        <p className="mt-3 text-sm text-foreground-muted" data-testid={`${testId}-unavailable`}>{t("org.resp.unavailable")}</p>
      ) : items.length === 0 ? (
        <p className="mt-3 text-sm text-foreground-muted" data-testid={`${testId}-empty`}>{t("org.resp.none")}</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {items.map((r) => (
            <li key={r.assignment_id} data-testid={`${testId}-item-${r.assignment_id}`} className="rounded-lg border border-border p-3">
              <p className="text-sm font-semibold text-foreground" dir="auto">{positionLabel(r.position, locale)} <span className="ms-1 rounded bg-surface-muted px-1.5 py-0.5 text-xs font-medium">{t(`org.type.${r.type}`)}</span>{r.is_primary_placement ? <span className="ms-1 text-xs text-foreground-muted">{t("org.details.placement")}</span> : null}{r.scheduled ? <span className="ms-1 text-xs text-foreground-muted">{t("org.details.scheduled")}</span> : null}</p>
              <p className="mt-1 text-xs text-foreground-muted">{formatDate(locale, r.starts_on)} → {r.ends_on ? formatDate(locale, r.ends_on) : t("org.details.open")}</p>
              <p className="mt-1 text-xs text-foreground-muted" data-testid={`${testId}-reports-${r.assignment_id}`}>
                {t("org.resp.reportsTo")}: {r.reports_to ? `${positionLabel(r.reports_to, locale)}${r.reports_to.holder ? ` (${r.reports_to.holder})` : ` (${t("org.vacant")})`}` : t("org.reparent.topLevel")}
              </p>
            </li>
          ))}
        </ul>
      )}
      {history && history.length > 0 ? (
        <details className="mt-3" data-testid={`${testId}-history`}>
          <summary className="cursor-pointer text-sm font-medium text-foreground">{t("org.details.history")} ({history.length})</summary>
          <ul className="mt-2 space-y-1">{history.map((a) => <li key={a.id} className="text-xs text-foreground-muted">{a.position?.title} · {t(`org.type.${a.type}`)} · {t(`org.assignmentStatus.${a.status}`)} · {formatDate(locale, a.starts_on)} → {a.ends_on ? formatDate(locale, a.ends_on) : t("org.details.open")}</li>)}</ul>
        </details>
      ) : null}
      {canManage ? <p className="mt-3"><Link href="/organizational-positions" className="text-sm font-medium text-brand-strong hover:underline" data-testid={`${testId}-manage`}>{t("org.resp.manage")}</Link></p> : null}
    </section>
  );
}
