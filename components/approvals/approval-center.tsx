"use client";
/**
 * Phase 4.1.C: Approval Center.
 *
 * What waits for the caller's decision and what they already decided. Every control comes from the backend's own
 * `actions` flags, so the screen never offers an action the API would refuse.
 */
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { useI18n } from "@/lib/i18n/client";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { SelectField, TextAreaField } from "@/components/ui/form-controls";
import { apCall, apErrorKey, SOURCE_KEY } from "@/lib/approvals/client";
import { rowPath, type Candidates, type InboxItem, type InboxPage } from "@/lib/approvals/types";
import { amount, ErrBox, OkBox, Pill, useLoad } from "@/components/approvals/shared";
import { RequestFocus } from "./request-focus";
import { PolicyExceptions, PermissionComponents, LeaveEvidence } from "./policy-exceptions";

type Mode = { kind: "approve" | "reject" | "reassign" | "intervene" | "interveneReject"; item: InboxItem };

export function ApprovalCenter() {
  const { t } = useI18n();
  const query = useSearchParams();
  const [scope, setScope] = useState<"pending" | "completed">(query.get("scope") === "completed" ? "completed" : "pending");
  const requestId = query.get("request_id"), requestType = query.get("request_type");
  const focusQuery = requestId && /^[1-9]\d{0,9}$/.test(requestId) && (requestType === "leave" || requestType === "permission")
    ? `&request_type=${requestType}&request_id=${requestId}` : "";
  const [tick, setTick] = useState(0);
  const [mode, setMode] = useState<Mode | null>(null);
  const [text, setText] = useState("");
  const [approver, setApprover] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const { data, failed } = useLoad<InboxPage>(`approvals?scope=${scope}${focusQuery}`, tick);
  const { data: candidates } = useLoad<Candidates>(mode?.kind === "reassign" ? `approver-candidates?step_id=${mode.item.step.id}` : null, tick);

  async function run() {
    if (!mode || busy) return;
    setBusy(true);
    setErr(null);
    setOk(null);
    const isReject = mode.kind === "reject" || mode.kind === "interveneReject";
    const path = `${rowPath(mode.item.request.type, mode.item.request.id)}/${mode.kind === "reassign" ? "reassign" : isReject ? "reject" : "approve"}`;
    const body =
      mode.kind === "reassign"
        ? { step_id: mode.item.step.id, approver_employee_id: Number(approver), reason: text.trim() === "" ? null : text.trim() }
        : isReject
          /* UAT-21: every decision names its step. Without it, a second decision by the same approver on the same
             request (one employee holding two consecutive steps) is refused by the backend and looks like a stale page. */
          ? { step_id: mode.item.step.id, rejection_reason: text.trim() === "" ? null : text.trim() }
          : { step_id: mode.item.step.id, comments: text.trim() === "" ? null : text.trim() };
    /* An exceptional decision names the step it decides, so the backend records exactly what was overridden.
       Phase 4.1 correction: an intervention is either an approval or a rejection, so both carry it. */
    if (mode.kind === "intervene" || mode.kind === "interveneReject") {
      Object.assign(body, { exceptional: true, step_id: mode.item.step.id });
    }

    const r = await apCall("POST", path, body);
    setBusy(false);
    if (r.ok) {
      setMode(null);
      setText("");
      setApprover("");
      setOk(mode.kind === "reassign" ? "approvalCenter.reassigned" : isReject ? "approvalCenter.rejected" : "approvalCenter.approved");
      setTick((n) => n + 1);
    } else setErr(apErrorKey(r));
  }

  function open(kind: Mode["kind"], item: InboxItem) {
    setErr(null);
    setOk(null);
    setText("");
    setApprover("");
    setMode({ kind, item });
  }

  return (
    <div className="grid gap-4" data-testid="approval-center">
      <RequestFocus />
      <ErrBox k={err} />
      <OkBox k={ok} testid="ac-ok" />
      <div role="tablist" className="flex gap-1 border-b border-border">
        {(["pending", "completed"] as const).map((s) => (
          <button
            key={s}
            role="tab"
            aria-selected={scope === s}
            data-testid={`ac-tab-${s}`}
            onClick={() => setScope(s)}
            className={`px-3 py-2 text-sm ${scope === s ? "border-b-2 border-brand-accent font-semibold text-foreground" : "text-foreground-muted"}`}
          >
            {t(`approvalCenter.${s}`)}
          </button>
        ))}
      </div>

      {failed ? <ErrBox k={failed} /> : null}
      {data && data.data.length === 0 ? (
        <p className="text-sm text-foreground-muted">{scope === "pending" ? t("approvalCenter.empty") : t("approvalCenter.emptyCompleted")}</p>
      ) : null}

      <ul className="grid gap-2">
        {(data?.data ?? []).map((item) => {
          const req = item.request;
          return (
            <li key={`${req.type}-${req.id}-${item.step.id}`} className="rounded-xl border border-border bg-surface p-3" data-testid={`ac-item-${req.type}-${req.id}`}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-foreground">{req.employee?.name ?? ""}</span>
                <Pill status={req.status} />
                <span className="text-xs text-foreground-muted">
                  {req.type === "leave"
                    ? `${req.leave_type ?? ""} · ${req.start_date} → ${req.end_date} · ${amount(req.deducted_leave_days, "days", t)}`
                    : `${req.date} · ${req.start_time} → ${req.end_time} · ${amount(req.duration_hours, "hours", t)}`}
                </span>
                <span className="text-xs text-foreground-muted">
                  {t("approvals.common.step")} {item.step.step_order} / {item.workflow.total_steps} · {t(SOURCE_KEY(item.step.source))}
                  {item.step.approver ? ` · ${item.step.approver.name}` : ""}
                </span>
              </div>
              {req.reason ? <p className="mt-1 text-xs text-foreground-muted">{req.reason}</p> : null}
              <PolicyExceptions items={req.policy_exceptions} /><PermissionComponents items={req.settlement_components}/><LeaveEvidence reference={req.evidence_reference} attached={req.has_evidence} date={req.special_event_date}/>
              {item.step.requires_resolution ? <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">{t("approvalCenter.requiresResolution")}</p> : null}
              {item.step.comments ? <p className="mt-1 text-xs text-foreground-muted">{item.step.comments}</p> : null}
              {req.rejection_reason ? <p className="mt-1 text-xs text-danger">{t("approvals.common.rejectionReason")}: {req.rejection_reason}</p> : null}

              <div className="mt-2 flex flex-wrap gap-2">
                {item.actions.can_decide ? (
                  <>
                    <Button type="button" className="h-8 px-3" onClick={() => open("approve", item)} data-testid={`ac-approve-${req.type}-${req.id}`}>
                      {t("approvals.common.approve")}
                    </Button>
                    <Button type="button" variant="ghost" className="h-8 px-3" onClick={() => open("reject", item)} data-testid={`ac-reject-${req.type}-${req.id}`}>
                      {t("approvals.common.reject")}
                    </Button>
                  </>
                ) : null}
                {item.actions.can_reassign ? (
                  <Button type="button" variant="ghost" className="h-8 px-3" onClick={() => open("reassign", item)} data-testid={`ac-reassign-${req.type}-${req.id}`}>
                    {t("approvals.common.reassign")}
                  </Button>
                ) : null}
                {item.actions.can_intervene ? (
                  <>
                    <Button type="button" variant="ghost" className="h-8 px-3" onClick={() => open("intervene", item)} data-testid={`ac-intervene-${req.type}-${req.id}`}>
                      {t("approvalCenter.intervene")}
                    </Button>
                    {/* Phase 4.1 correction: HR may also intervene to reject, not only to approve. */}
                    <Button type="button" variant="ghost" className="h-8 px-3" onClick={() => open("interveneReject", item)} data-testid={`ac-intervene-reject-${req.type}-${req.id}`}>
                      {t("approvalCenter.interveneReject")}
                    </Button>
                  </>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>

      <Modal
        open={mode !== null}
        title={
          mode?.kind === "approve" ? t("approvalCenter.approveTitle")
            : mode?.kind === "reject" ? t("approvalCenter.rejectTitle")
              : mode?.kind === "interveneReject" ? t("approvalCenter.interveneRejectTitle")
              : mode?.kind === "reassign" ? t("approvalCenter.reassignTitle")
                : t("approvalCenter.interveneTitle")
        }
        onClose={() => setMode(null)}
        pending={busy}
        dirty={text.trim() !== "" || approver !== ""}
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" data-modal-cancel onClick={() => setMode(null)} disabled={busy}>
              {t("approvals.common.close")}
            </Button>
            <Button type="button" onClick={run} loading={busy} disabled={mode?.kind === "reassign" && approver === ""} data-testid="ac-confirm">
              {t("approvals.common.confirm")}
            </Button>
          </div>
        }
      >
        <div className="grid gap-3">
          <p className="text-sm text-foreground">
            {mode?.kind === "approve" ? t("approvalCenter.approveBody")
              : mode?.kind === "reject" ? t("approvalCenter.rejectBody")
                : mode?.kind === "interveneReject" ? t("approvalCenter.interveneRejectBody")
                : mode?.kind === "reassign" ? t("approvalCenter.reassignBody")
                  : t("approvalCenter.interveneBody")}
          </p>
          {mode?.kind === "reassign" ? (
            <SelectField
              id="ac-approver"
              label={t("approvals.common.reassign")}
              required
              value={approver}
              onChange={setApprover}
              options={[{ value: "", label: t("workflowSettings.chooseEmployee") }, ...(candidates?.approvers ?? []).map((c) => ({ value: String(c.id), label: c.name }))]}
            />
          ) : null}
          {mode?.kind !== "reassign" ? (
            <TextAreaField
              id="ac-text"
              label={`${mode?.kind === "reject" || mode?.kind === "interveneReject" ? t("approvals.common.rejectionReason") : t("approvals.common.comments")} (${t("approvals.common.optional")})`}
              value={text}
              onChange={setText}
              maxLength={1000}
            />
          ) : (
            <TextAreaField id="ac-reason" label={`${t("approvals.common.reason")} (${t("approvals.common.optional")})`} value={text} onChange={setText} maxLength={1000} />
          )}
        </div>
      </Modal>
    </div>
  );
}
