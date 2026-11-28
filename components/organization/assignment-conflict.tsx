"use client";

/* UAT-03 / UAT-04: occupancy summary and the explanation of an assignment conflict. Display only. Every action offered here is one the server
 * listed for that assignment, and each opens the existing confirmation dialog. Nothing is corrected or changed automatically. */
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/client";
import { formatDate } from "@/lib/i18n/format";
import type { OrgAssignmentRow } from "@/lib/org/types";

export interface ConflictItem {
  assignment_id: number; employee_id: number; employee_name: string | null; type: "primary" | "acting" | "deputy"; status: "active" | "scheduled" | "ended" | "cancelled";
  starts_on: string; ends_on: string | null; end_cause: string | null; actions: string[];
}
export interface ConflictInfo { code: string; position_id: number; occupancy_type: "single" | "multiple"; capacity: number | null; current_primary: number; conflicts: ConflictItem[]; earliest_start: string | null }
export type ConflictAction = "end" | "void" | "correct" | "reinstate";

export function parseConflict(data: unknown, code: string | null): ConflictInfo | null {
  const d = data as Partial<ConflictInfo> & { earliest_start?: unknown } | null;
  if (!d || !code || !Array.isArray(d.conflicts) || d.conflicts.length === 0) return null;
  return { ...(d as ConflictInfo), code, earliest_start: typeof d.earliest_start === "string" ? d.earliest_start : null };
}

export function occupancyKey(type?: string, capacity?: number | null): "single" | "unlimited" | "capped" {
  return type === "multiple" ? (capacity ? "capped" : "unlimited") : "single";
}

export function OccupancySummary({ type, capacity, headcount, testId = "occupancy-summary" }: { type?: string; capacity?: number | null; headcount?: number; testId?: string }) {
  const { t } = useI18n();
  const k = occupancyKey(type, capacity);
  const count = headcount ?? 0;
  const text = k === "single" ? t("org.occ.sumSingle", { count }) : k === "unlimited" ? t("org.occ.sumUnlimited", { count }) : t("org.occ.sumCapped", { count, cap: capacity ?? 0 });
  return <p className="text-xs text-foreground-muted" data-testid={testId} data-occupancy={k}>{text}</p>;
}

export function PrimaryHint({ type, capacity, headcount }: { type?: string; capacity?: number | null; headcount?: number }) {
  const { t } = useI18n();
  const k = occupancyKey(type, capacity);
  const text = k === "single" ? t("org.occ.hintPrimarySingle") : k === "unlimited" ? t("org.occ.hintPrimaryUnlimited") : t("org.occ.hintPrimaryCapped", { cap: capacity ?? 0, count: headcount ?? 0 });
  return <p className="text-xs text-foreground-muted" data-testid="as-hint-primary" data-occupancy={k}>{text}</p>;
}

export function toAssignmentRow(c: ConflictItem, position: { id: number; code: string; title: string }): OrgAssignmentRow {
  return { id: c.assignment_id, type: c.type, status: c.status, starts_on: c.starts_on, ends_on: c.ends_on, is_primary_placement: false, reason: null, end_cause: c.end_cause, end_reason: null,
    scheduled: c.status === "scheduled", employee: { id: c.employee_id, name: c.employee_name ?? "", terminated: false }, position };
}

export function ConflictPanel({ info, onAction, canEditOccupancy, onEditOccupancy }: { info: ConflictInfo; onAction: (a: ConflictAction, c: ConflictItem) => void; canEditOccupancy: boolean; onEditOccupancy?: () => void }) {
  const { t, locale } = useI18n();
  const anyAction = info.conflicts.some((c) => c.actions.length > 0);
  const title = info.code === "capacity_full" ? t("org.conflict.titleCapacity", { cap: info.capacity ?? 0 })
    : info.code === "acting_conflict" ? t("org.conflict.titleActing")
    : info.code === "duplicate_assignment" ? t("org.conflict.titleDuplicate") : t("org.conflict.titleSingle");
  const label: Record<ConflictAction, string> = { end: t("org.assignment.end"), void: t("org.correction.openVoid"), correct: t("org.correction.openReplace"), reinstate: t("org.correction.openReinstate") };
  return (
    <div className="mt-2 space-y-2 rounded-lg border border-border bg-surface-muted p-3 text-sm" data-testid="conflict-panel" data-code={info.code}>
      <p className="font-medium text-foreground" data-testid="conflict-title">{title}</p>
      <OccupancySummary type={info.occupancy_type} capacity={info.capacity} headcount={info.current_primary} testId="conflict-occupancy" />
      <p className="text-xs font-semibold uppercase text-foreground-muted">{t("org.conflict.blocking")}</p>
      <ul className="space-y-2">
        {info.conflicts.map((c) => (
          <li key={c.assignment_id} data-testid={`conflict-item-${c.assignment_id}`} className="rounded-md border border-border bg-surface p-2">
            <p className="font-medium text-foreground" dir="auto">{c.employee_name} · {t(`org.type.${c.type}`)} · {t(`org.conflict.status_${c.status}`)}</p>
            <p className="text-xs text-foreground-muted">{formatDate(locale, c.starts_on)} → {c.ends_on ? formatDate(locale, c.ends_on) : t("org.details.open")}</p>
            <div className="mt-1 flex flex-wrap gap-1">
              {c.actions.map((a) => (
                <button key={a} type="button" data-testid={`conflict-${a}-${c.assignment_id}`} onClick={() => onAction(a as ConflictAction, c)}
                  className="rounded-md border border-border bg-surface px-2 py-1 text-xs font-medium text-foreground hover:bg-surface-muted">{label[a as ConflictAction]}</button>
              ))}
            </div>
            {c.actions.length === 0 ? <p className="mt-1 text-xs text-foreground-muted" data-testid={`conflict-none-${c.assignment_id}`}>{t("org.conflict.none")}</p> : null}
          </li>
        ))}
      </ul>
      {!anyAction && info.earliest_start ? <p className="text-xs text-foreground" data-testid="conflict-earliest">{t("org.errors.seat_held_until", { date: formatDate(locale, info.earliest_start) })}</p> : null}
      {anyAction ? <p className="text-xs text-foreground-muted" data-testid="conflict-legend">{t("org.conflict.legend")}</p> : null}
      {info.code === "primary_conflict" && info.occupancy_type === "single" && canEditOccupancy && onEditOccupancy ? (
        <div>
          <p className="text-xs text-foreground-muted">{t("org.conflict.editOccupancyNote")}</p>
          <Button type="button" variant="ghost" className="mt-1 h-8 px-3 text-xs" data-testid="conflict-edit-occupancy" onClick={onEditOccupancy}>{t("org.conflict.editOccupancy")}</Button>
        </div>
      ) : null}
    </div>
  );
}
