"use client";

import { useEffect, useState } from "react";
import { apCall } from "@/lib/approvals/client";
import { rowPath, type LeaveRow, type PermissionRow } from "@/lib/approvals/types";
import { useI18n } from "@/lib/i18n/client";
import { Timeline, Pill } from "./shared";
import { PolicyExceptions, PermissionComponents, LeaveEvidence } from "./policy-exceptions";
import { WorkflowRepair } from "./workflow-repair";

export function RequestFocus({ repair = false }: { repair?: boolean } = {}) {
  const { t } = useI18n();
  const [record, setRecord] = useState<{ type: "leave" | "permission"; row: LeaveRow | PermissionRow } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const type = query.get("request_type"), id = query.get("request_id");
    if ((type !== "leave" && type !== "permission") || !id || !/^[1-9]\d{0,9}$/.test(id)) return;
    let live = true;
    apCall("GET", rowPath(type, Number(id))).then((r) => {
      if (!live) return;
      if (r.ok) setRecord({ type, row: (r.data as { data: LeaveRow | PermissionRow }).data });
      else setFailed(true);
    });
    return () => { live = false; };
  }, []);
  if (failed) return <p role="status" data-testid="request-focus-unavailable">{t("notifications.requestUnavailable")}</p>;
  if (!record) return null;
  return <section className="rounded-xl border border-border bg-surface p-4" data-testid="request-focus">
    <h2>{t(`myRequests.${record.type}`)} #{record.row.id} <Pill status={record.row.status} /></h2>
    <PolicyExceptions items={record.row.policy_exceptions} />{record.type === "leave" ? <LeaveEvidence reference={(record.row as LeaveRow).evidence_reference} attached={(record.row as LeaveRow).has_evidence} date={(record.row as LeaveRow).special_event_date}/> : null}{record.type === "permission" ? <PermissionComponents items={(record.row as PermissionRow).settlement_components}/> : null}
    <Timeline workflow={record.row.workflow} testid="request-focus-timeline" />
    {repair && record.row.workflow?.id ? <div className="mt-3"><WorkflowRepair workflowId={record.row.workflow.id} /></div> : null}
  </section>;
}
