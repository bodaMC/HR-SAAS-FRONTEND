"use client";
/**
 * Phase 4.1.C: HR Request Management.
 *
 * The administrative capabilities of Phase 4.1.A, exposed only to the permissions that own them: reassigning an
 * unresolved approver, an exceptional decision, a documented correction or cancellation with balance resolution,
 * recording executive leave, and repairing a legacy workflow sequence. The backend re-checks every one of them.
 */
import { useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n/client";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { SelectField, TextAreaField, TextField } from "@/components/ui/form-controls";
import { apCall, apErrorKey, fieldKeys, SOURCE_KEY } from "@/lib/approvals/client";
import {
  rowPath, type Candidates, type InboxItem, type InboxPage, type LeaveRow, type LeaveTypeRow, type Page, type PermissionRow,
} from "@/lib/approvals/types";
import { amount, ErrBox, OkBox, Pill, Timeline, useLoad } from "@/components/approvals/shared";
import { PolicyExceptions, PermissionComponents, LeaveEvidence } from "./policy-exceptions";
import { RequestFocus } from "./request-focus";

type Scope = "all" | "unresolved" | "legacy";
type Row = { kind: "leave" | "permission"; leave?: LeaveRow; permission?: PermissionRow };
type EmployeeOption = { id: number; first_name?: string; last_name?: string; employee_number?: string | null };
type BalanceBucket = { bucket: string; unit: string; records: { id: number; year: number; month: number | null; values: number[] }[] };

type Action =
  | { kind: "reassign"; stepId: number; label: string; type: "leave" | "permission"; id: number }
  | { kind: "cancel"; type: "leave" | "permission"; id: number; needsBalance: boolean; requiresReason: boolean }
  | { kind: "resolve-legacy"; workflowId: number }
  | { kind: "executive" };

export function HrRequests({ perms }: { perms: { resolve: boolean; correct: boolean; intervene: boolean; submitOnBehalf: boolean } }) {
  const { t } = useI18n();
  const [scope, setScope] = useState<Scope>("all");
  const [status, setStatus] = useState("");
  const [tick, setTick] = useState(0);
  const [action, setAction] = useState<Action | null>(null);
  const [reason, setReason] = useState("");
  const [evidence, setEvidence] = useState("");
  const [balance, setBalance] = useState("");
  const [approver, setApprover] = useState("");
  const [search, setSearch] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const [leaveType, setLeaveType] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [busy, setBusy] = useState(false);
  /* Phase 4.1 correction: a documented historical usage charges a real balance record, chosen from what exists. */
  const [buckets, setBuckets] = useState<BalanceBucket[] | null>(null);
  const [bucket, setBucket] = useState("");
  const [recordId, setRecordId] = useState("");
  const [usageAmount, setUsageAmount] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [fieldErr, setFieldErr] = useState<Record<string, string>>({});

  const listQuery = `?mine=0${status ? `&status=${status}` : ""}`;
  const { data: leaves, failed: leavesFailed } = useLoad<Page<LeaveRow>>(scope === "all" ? `leave-requests${listQuery}` : null, tick);
  const { data: permissions, failed: permissionsFailed } = useLoad<Page<PermissionRow>>(scope === "all" ? `permission-requests${listQuery}` : null, tick);
  const { data: inbox, failed } = useLoad<InboxPage>(scope === "all" ? null : `approvals?scope=${scope}`, tick);
  const { data: candidates } = useLoad<Candidates>(action?.kind === "reassign" ? `approver-candidates?step_id=${action.stepId}` : null, tick);
  const { data: leaveTypes } = useLoad<Page<LeaveTypeRow>>("leave-types", 0);
  const { data: people } = useLoad<Page<EmployeeOption>>(search.trim() === "" ? null : `employees?search=${encodeURIComponent(search.trim())}`, tick);

  const rows = useMemo<Row[]>(() => {
    const l: Row[] = (leaves?.data ?? []).map((leave) => ({ kind: "leave", leave }));
    const p: Row[] = (permissions?.data ?? []).map((permission) => ({ kind: "permission", permission }));
    return [...l, ...p].sort((a, b) => (b.leave?.created_at ?? b.permission?.created_at ?? "").localeCompare(a.leave?.created_at ?? a.permission?.created_at ?? ""));
  }, [leaves, permissions]);

  function open(next: Action) {
    setErr(null);
    setOk(null);
    setFieldErr({});
    setReason("");
    setEvidence("");
    setBalance("");
    setBuckets(null);
    setBucket("");
    setRecordId("");
    setUsageAmount("");
    setApprover("");
    setAction(next);
  }

  async function run() {
    if (!action || busy) return;
    setBusy(true);
    setErr(null);
    setOk(null);
    const usage = balance === "verified_usage" && bucket !== "" && recordId !== "" && Number(usageAmount) > 0
      ? [{ bucket, id: Number(recordId), amount: Math.round(Number(usageAmount) * 100) }]
      : [];
    const resolution = balance === "" ? {} : { balance_resolution: balance, evidence: evidence.trim(), ...(usage.length > 0 ? { usage } : {}) };
    const path =
      action.kind === "reassign" ? `${rowPath(action.type, action.id)}/reassign`
        : action.kind === "cancel" ? `${rowPath(action.type, action.id)}/cancel`
          : action.kind === "resolve-legacy" ? `approval-workflows/${action.workflowId}/resolve-legacy`
            : "leave-requests";
    const body =
      action.kind === "reassign"
        ? { step_id: action.stepId, approver_employee_id: Number(approver), reason: reason.trim() === "" ? null : reason.trim() }
        : action.kind === "cancel"
          ? { reason: reason.trim() === "" ? null : reason.trim(), ...resolution }
          : action.kind === "resolve-legacy"
            ? { reason: reason.trim(), ...resolution }
            : {
                executive_leave_recording: true,
                employee_id: Number(employeeId),
                leave_type_id: Number(leaveType),
                start_date: start,
                end_date: end,
                reason: reason.trim() === "" ? null : reason.trim(),
              };

    const r = await apCall("POST", path as string, body);
    setBusy(false);
    if (r.ok) {
      setAction(null);
      setOk(action.kind === "resolve-legacy" ? "hrRequests.resolved" : action.kind === "executive" ? "hrRequests.recorded" : "myRequests.cancelled");
      setTick((n) => n + 1);
    } else { setErr(apErrorKey(r)); setFieldErr(fieldKeys(r)); }
  }

  /* The records a correction may charge, read only when HR asks for the documented-usage path. */
  async function chooseBalance(value: string) {
    setBalance(value);
    setBucket("");
    setRecordId("");
    setUsageAmount("");
    if (value !== "verified_usage" || action?.kind !== "cancel") {
      setBuckets(null);
      return;
    }
    const r = await apCall("GET", `balance-reconciliation?request_type=${action.type}&request_id=${action.id}`);
    setBuckets(r.ok ? ((r.data as { buckets?: BalanceBucket[] }).buckets ?? []) : []);
  }

  const chosenBucket = buckets?.find((b) => b.bucket === bucket) ?? null;

  const title = action?.kind === "reassign" ? t("approvalCenter.reassignTitle")
    : action?.kind === "cancel" ? t("myRequests.cancelTitle")
      : action?.kind === "resolve-legacy" ? t("hrRequests.resolveLegacy")
        : t("hrRequests.executive");

  return (
    <div className="grid gap-4" data-testid="hr-requests">
      <RequestFocus repair />
      <ErrBox k={err} />
      <OkBox k={ok} testid="hr-ok" />
      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" className="flex gap-1 border-b border-border">
          {(["all", "unresolved", "legacy"] as Scope[]).map((s) => (
            <button
              key={s}
              role="tab"
              aria-selected={scope === s}
              data-testid={`hr-tab-${s}`}
              onClick={() => setScope(s)}
              className={`px-3 py-2 text-sm ${scope === s ? "border-b-2 border-brand-accent font-semibold text-foreground" : "text-foreground-muted"}`}
            >
              {t(`hrRequests.${s}`)}
            </button>
          ))}
        </div>
        {scope === "all" ? (
          <div className="ms-auto flex items-end gap-2">
            <SelectField
              id="hr-status"
              label={t("hrRequests.filterStatus")}
              value={status}
              onChange={setStatus}
              options={[{ value: "", label: t("approvals.common.all") }, ...["pending", "approved", "rejected", "cancelled"].map((s) => ({ value: s, label: t(`approvals.status.${s}`) }))]}
            />
          </div>
        ) : null}
        {perms.submitOnBehalf ? (
          <Button type="button" variant="ghost" className="h-9 px-3" onClick={() => open({ kind: "executive" })} data-testid="hr-executive">
            {t("hrRequests.executive")}
          </Button>
        ) : null}
      </div>

      <ErrBox k={failed ?? leavesFailed ?? permissionsFailed} />

      {scope === "all" ? (
        <>
          {rows.length === 0 ? <p className="text-sm text-foreground-muted">{t("hrRequests.empty")}</p> : null}
          <ul className="grid gap-2">
            {rows.map((row) => {
              const id = (row.leave?.id ?? row.permission?.id) as number;
              const wf = row.leave?.workflow ?? row.permission?.workflow;
              const current = wf?.steps?.find((s) => s.step_order === wf.current_step_order);
              return (
                <li key={`${row.kind}-${id}`} className="rounded-xl border border-border bg-surface p-3" data-testid={`hr-row-${row.kind}-${id}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-foreground">
                      {row.leave?.employee ? `${row.leave.employee.first_name ?? ""} ${row.leave.employee.last_name ?? ""}` : `${row.permission?.employee?.first_name ?? ""} ${row.permission?.employee?.last_name ?? ""}`}
                    </span>
                    <Pill status={row.leave?.status ?? row.permission?.status ?? ""} />
                    <span className="text-xs text-foreground-muted">
                      {row.kind === "leave" ? `${row.leave?.start_date} → ${row.leave?.end_date}` : `${row.permission?.date} · ${amount(row.permission?.duration_hours, "hours", t)}`}
                    </span>
                    {current ? <span className="text-xs text-foreground-muted">· {t("approvals.common.step")} {current.step_order}: {t(SOURCE_KEY(current.role_type))}</span> : null}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {/* Only a request that can still move offers these: the API refuses both on a finished request. */}
                    {wf?.can_reassign && current ? (
                      <Button type="button" variant="ghost" className="h-8 px-3" onClick={() => open({ kind: "reassign", stepId: current.id, label: `${row.kind}-${id}`, type: row.kind, id })} data-testid={`hr-reassign-${row.kind}-${id}`}>
                        {t("approvals.common.reassign")}
                      </Button>
                    ) : null}
                    {(row.leave?.actions ?? row.permission?.actions)?.can_cancel ? (
                      <Button type="button" variant="ghost" className="h-8 px-3" onClick={() => open({ kind: "cancel", type: row.kind, id, needsBalance: Boolean((row.leave?.actions ?? row.permission?.actions)?.balance_resolution_required), requiresReason: Boolean((row.leave?.actions ?? row.permission?.actions)?.cancellation_requires_reason) })} data-testid={`hr-cancel-${row.kind}-${id}`}>
                        {t("hrRequests.correct")}
                      </Button>
                    ) : null}
                  </div>
                  <div className="mt-2">
                    <PolicyExceptions items={row.leave?.policy_exceptions ?? row.permission?.policy_exceptions} /><PermissionComponents items={row.permission?.settlement_components}/><LeaveEvidence reference={row.leave?.evidence_reference} attached={row.leave?.has_evidence} date={row.leave?.special_event_date}/>
                    <Timeline workflow={wf} testid={`hr-wf-${row.kind}-${id}`} />
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <>
          {inbox && inbox.data.length === 0 ? <p className="text-sm text-foreground-muted">{t("hrRequests.empty")}</p> : null}
          <ul className="grid gap-2">
            {(inbox?.data ?? []).map((item: InboxItem) => (
              <li key={`${item.request.type}-${item.request.id}-${item.step.id}`} className="rounded-xl border border-border bg-surface p-3" data-testid={`hr-inbox-${item.request.type}-${item.request.id}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-foreground">{item.request.employee?.name ?? ""}</span>
                  <Pill status={item.request.status} />
                  <span className="text-xs text-foreground-muted">
                    {item.request.type === "leave" ? `${item.request.start_date} → ${item.request.end_date}` : `${item.request.date} · ${amount(item.request.duration_hours, "hours", t)}`}
                  </span>
                  <span className="text-xs text-foreground-muted">· {t("approvals.common.step")} {item.step.step_order} · {t(SOURCE_KEY(item.step.source))}</span>
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {perms.resolve ? (
                    <Button type="button" variant="ghost" className="h-8 px-3" onClick={() => open({ kind: "resolve-legacy", workflowId: item.workflow.id })} data-testid={`hr-resolve-${item.workflow.id}`}>
                      {t("hrRequests.resolveLegacy")}
                    </Button>
                  ) : null}
                  {perms.resolve ? (
                    <Button type="button" variant="ghost" className="h-8 px-3" onClick={() => open({ kind: "reassign", stepId: item.step.id, label: String(item.workflow.id), type: item.request.type, id: item.request.id })} data-testid={`hr-reassign-step-${item.step.id}`}>
                      {t("approvals.common.reassign")}
                    </Button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      <Modal
        open={action !== null}
        title={title}
        onClose={() => setAction(null)}
        pending={busy}
        dirty={reason.trim() !== "" || evidence.trim() !== "" || approver !== "" || employeeId !== ""}
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" data-modal-cancel onClick={() => setAction(null)} disabled={busy}>
              {t("approvals.common.close")}
            </Button>
            <Button type="button" onClick={run} loading={busy} data-testid="hr-confirm">
              {t("approvals.common.confirm")}
            </Button>
          </div>
        }
      >
        <div className="grid gap-3">
          {action?.kind === "reassign" ? (
            <SelectField
              id="hr-approver"
              label={t("approvalCenter.reassignBody")}
              required
              value={approver}
              onChange={setApprover}
              options={[{ value: "", label: t("workflowSettings.chooseEmployee") }, ...(candidates?.approvers ?? []).map((c) => ({ value: String(c.id), label: c.name }))]}
            />
          ) : null}

          {action?.kind === "executive" ? (
            <>
              <TextField id="hr-search" label={t("approvals.common.search")} value={search} onChange={setSearch} />
              <SelectField
                id="hr-employee"
                label={t("hrRequests.chooseEmployee")}
                required
                value={employeeId}
                onChange={setEmployeeId}
                options={[
                  { value: "", label: t("workflowSettings.chooseEmployee") },
                  ...(people?.data ?? []).map((p) => ({
                    value: String(p.id),
                    label: `${[p.first_name, p.last_name].filter(Boolean).join(" ")}${p.employee_number ? ` (${p.employee_number})` : ""}`,
                  })),
                ]}
              />
              <SelectField
                id="hr-leave-type"
                label={t("myRequests.leaveType")}
                required
                value={leaveType}
                onChange={setLeaveType}
                options={[{ value: "", label: t("myRequests.chooseLeaveType") }, ...(leaveTypes?.data ?? []).map((lt) => ({ value: String(lt.id), label: lt.name }))]}
              />
              <div className="grid gap-3 sm:grid-cols-2">
                <TextField id="hr-start" label={t("myRequests.startDate")} type="date" required value={start} onChange={setStart} />
                <TextField id="hr-end" label={t("myRequests.endDate")} type="date" required value={end} onChange={setEnd} />
              </div>
              <p className="text-xs text-foreground-muted">{t("hrRequests.executiveHint")}</p>
            </>
          ) : null}

          {(action?.kind === "cancel" && action.needsBalance) || action?.kind === "resolve-legacy" ? (
            <>
              <SelectField
                id="hr-balance"
                label={t("hrRequests.balanceResolution")}
                value={balance}
                onChange={chooseBalance}
                options={[
                  { value: "", label: t("hrRequests.balanceNone") },
                  { value: "no_usage", label: t("hrRequests.balanceNoUsage") },
                  ...(action.kind === "cancel" ? [{ value: "already_settled", label: t("hrRequests.balanceSettled") }] : []),
                  ...(action.kind === "cancel" ? [{ value: "verified_usage", label: t("hrRequests.balanceVerified") }] : []),
                ]}
              />
              {balance === "verified_usage" ? (
                buckets === null ? (
                  <p className="text-xs text-foreground-muted">{t("approvals.common.loading")}</p>
                ) : buckets.length === 0 ? (
                  <p className="text-xs text-foreground-muted" data-testid="hr-balance-empty">{t("hrRequests.balanceNoRecords")}</p>
                ) : (
                  <>
                    <SelectField
                      id="hr-balance-bucket"
                      label={t("hrRequests.balanceBucket")}
                      required
                      value={bucket}
                      onChange={(v) => {
                        setBucket(v);
                        setRecordId("");
                        setUsageAmount("");
                      }}
                      options={[
                        { value: "", label: t("hrRequests.balanceChooseBucket") },
                        ...buckets.map((b) => ({ value: b.bucket, label: t(`hrRequests.buckets.${b.bucket}`) })),
                      ]}
                    />
                    {chosenBucket ? (
                      <>
                        <SelectField
                          id="hr-balance-record"
                          label={t("hrRequests.balanceRecord")}
                          required
                          value={recordId}
                          onChange={setRecordId}
                          options={[
                            { value: "", label: t("hrRequests.balanceChooseRecord") },
                            ...chosenBucket.records.map((rec) => ({
                              value: String(rec.id),
                              label: rec.month === null ? String(rec.year) : `${rec.year}-${String(rec.month).padStart(2, "0")}`,
                            })),
                          ]}
                        />
                        <TextField
                          id="hr-balance-amount"
                          label={`${t("hrRequests.balanceAmount")} (${t(`hrRequests.units.${chosenBucket.unit}`)})`}
                          type="number"
                          required
                          value={usageAmount}
                          onChange={setUsageAmount}
                        />
                      </>
                    ) : null}
                  </>
                )
              ) : null}
              {balance !== "" ? (
                <TextAreaField id="hr-evidence" label={t("hrRequests.evidence")} value={evidence} onChange={setEvidence} maxLength={1000} />
              ) : null}
              {balance !== "" ? <p className="text-xs text-foreground-muted">{t("hrRequests.evidenceHint")}</p> : null}
            </>
          ) : null}

          <TextAreaField
            id="hr-reason"
            label={action?.kind === "resolve-legacy" || (action?.kind === "cancel" && action.requiresReason) ? t("approvals.common.reason") : `${t("approvals.common.reason")} (${t("approvals.common.optional")})`}
            required={action?.kind === "resolve-legacy" || (action?.kind === "cancel" && action.requiresReason)}
            error={fieldErr.reason ? t(fieldErr.reason) : null}
            value={reason}
            onChange={setReason}
            maxLength={1000}
          />
          {action?.kind === "resolve-legacy" ? <p className="text-xs text-foreground-muted">{t("hrRequests.resolveLegacyBody")}</p> : null}
        </div>
      </Modal>
    </div>
  );
}
