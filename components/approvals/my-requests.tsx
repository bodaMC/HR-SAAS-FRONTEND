"use client";
/**
 * Phase 4.1.C: My Requests.
 *
 * The requester's own leave and permission requests. The submission form shows the routing preview the backend
 * resolves from the configured route, so what is shown before submitting is what the submission creates. A
 * substitute or an alternative approver is only offered where the backend says one is needed or allowed.
 */
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n/client";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { SelectField, TextAreaField, TextField } from "@/components/ui/form-controls";
import { apCall, apErrorKey, fieldKeys, ISSUE_KEY, SOURCE_KEY } from "@/lib/approvals/client";
import {
  employeeName, rowPath,
  type Candidates, type LeaveRow, type LeaveTypeRow, type Page, type PermissionRow, type RoutingPreview,
} from "@/lib/approvals/types";
import { amount, ErrBox, OkBox, Pill, Timeline, useLoad } from "@/components/approvals/shared";
import { RequestFocus } from "./request-focus";

type Kind = "leave" | "permission";
type Row = { kind: Kind; leave?: LeaveRow; permission?: PermissionRow };

const currentApprover = (row: Row): string => {
  const wf = row.kind === "leave" ? row.leave?.workflow : row.permission?.workflow;
  if (!wf || wf.status !== "pending") return "";
  const step = (wf.steps ?? []).find((s) => s.step_order === wf.current_step_order);
  return step?.approver_employee ? employeeName(step.approver_employee) : "";
};

export function MyRequests({ canManageLeaveTypes = false }: { canManageLeaveTypes?: boolean }) {
  const { t } = useI18n();
  const [tick, setTick] = useState(0);
  const query = useSearchParams();
  const [kind, setKind] = useState<Kind>(query.get("request_type") === "permission" ? "permission" : "leave");
  const [open, setOpen] = useState<Kind | null>(null);
  const [detail, setDetail] = useState<Row | null>(null);
  const [cancelling, setCancelling] = useState<Row | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  /* mine=1 keeps this list to the caller even for a role that may see the whole tenant. */
  const { data: leaves, failed: leavesFailed } = useLoad<Page<LeaveRow>>("leave-requests?mine=1", tick);
  const { data: permissions, failed: permsFailed } = useLoad<Page<PermissionRow>>("permission-requests?mine=1", tick);

  const rows = useMemo<Row[]>(() => {
    const l: Row[] = (leaves?.data ?? []).map((leave) => ({ kind: "leave", leave }));
    const p: Row[] = (permissions?.data ?? []).map((permission) => ({ kind: "permission", permission }));
    return [...l, ...p].filter((row) => row.kind === kind).sort((a, b) => {
      const da = a.leave?.created_at ?? a.permission?.created_at ?? "";
      const db = b.leave?.created_at ?? b.permission?.created_at ?? "";
      return db.localeCompare(da);
    });
  }, [leaves, permissions, kind]);

  const failed = leavesFailed ?? permsFailed;

  async function cancel() {
    if (!cancelling || busy) return;
    setErr(null);
    setOk(null);
    setBusy(true);
    const path = rowPath(cancelling.kind, (cancelling.leave?.id ?? cancelling.permission?.id) as number);
    const r = await apCall("POST", `${path}/cancel`, cancelReason.trim() === "" ? {} : { reason: cancelReason.trim() });
    setBusy(false);
    if (r.ok) {
      setCancelling(null);
      setCancelReason("");
      setOk("myRequests.cancelled");
      setTick((n) => n + 1);
    } else setErr(apErrorKey(r));
  }

  return (
    <div className="grid gap-4" data-testid="my-requests">
      <RequestFocus />
      <ErrBox k={err} />
      <OkBox k={ok} testid="mr-ok" />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="tablist" className="flex gap-1 border-b border-border">
          {(["leave", "permission"] as Kind[]).map((k) => (
            <button
              key={k}
              role="tab"
              aria-selected={kind === k}
              data-testid={`mr-tab-${k}`}
              onClick={() => { setKind(k); setErr(null); setOk(null); setDetail(null); }}
              className={`px-3 py-2 text-sm ${kind === k ? "border-b-2 border-brand-accent font-semibold text-foreground" : "text-foreground-muted"}`}
            >
              {t(`myRequests.${k}`)}
            </button>
          ))}
        </div>
        <Button type="button" onClick={() => { setErr(null); setOk(null); setOpen(kind); }} data-testid="mr-new">
          {kind === "leave" ? t("myRequests.newLeave") : t("myRequests.newPermission")}
        </Button>
      </div>

      {failed ? <ErrBox k={failed} /> : null}
      {rows.length === 0 ? <p className="text-sm text-foreground-muted">{t("myRequests.empty")}</p> : null}

      <ul className="grid gap-2">
        {rows.map((row) => {
          const id = row.leave?.id ?? row.permission?.id;
          const status = row.leave?.status ?? row.permission?.status ?? "";
          const approver = currentApprover(row);
          return (
            <li key={`${row.kind}-${id}`} className="rounded-xl border border-border bg-surface p-3" data-testid={`mr-row-${row.kind}-${id}`}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-foreground">
                  {row.kind === "leave" ? row.leave?.leave_type?.name ?? t("myRequests.leave") : t(`myRequests.permissionTypes.${row.permission?.type ?? "normal"}`)}
                </span>
                <Pill status={status} />
                <span className="text-xs text-foreground-muted">
                  {row.kind === "leave"
                    ? `${row.leave?.start_date} → ${row.leave?.end_date} · ${amount(row.leave?.deducted_leave_days, "days", t)}`
                    : `${row.permission?.date} · ${row.permission?.start_time} → ${row.permission?.end_time} · ${amount(row.permission?.duration_hours, "hours", t)}`}
                </span>
              </div>
              {approver ? <p className="mt-1 text-xs text-foreground-muted">{t("approvals.common.currentApprover")}: {approver}</p> : null}
              {row.leave?.rejection_reason ?? row.permission?.rejection_reason ? (
                <p className="mt-1 text-xs text-danger">
                  {t("approvals.common.rejectionReason")}: {row.leave?.rejection_reason ?? row.permission?.rejection_reason}
                </p>
              ) : null}
              <div className="mt-2 flex flex-wrap gap-2">
                <Button type="button" variant="ghost" className="h-8 px-3" onClick={() => setDetail(row)} data-testid={`mr-timeline-${row.kind}-${id}`}>
                  {t("myRequests.viewTimeline")}
                </Button>
                {(row.leave?.actions ?? row.permission?.actions)?.can_cancel ? (
                  <Button type="button" variant="ghost" className="h-8 px-3" onClick={() => { setErr(null); setOk(null); setCancelling(row); }} data-testid={`mr-cancel-${row.kind}-${id}`}>
                    {t("approvals.common.cancelRequest")}
                  </Button>
                ) : null}
              </div>
              {detail?.kind === row.kind && (detail.leave?.id ?? detail.permission?.id) === id ? (
                <div className="mt-3 border-t border-border pt-3">
                  <Timeline workflow={row.leave?.workflow ?? row.permission?.workflow} testid={`mr-wf-${row.kind}-${id}`} />
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>

      {open ? <NewRequest kind={open} canManageLeaveTypes={canManageLeaveTypes} onClose={() => setOpen(null)} onDone={() => { setOpen(null); setOk("myRequests.submitted"); setTick((n) => n + 1); }} /> : null}

      <Modal
        open={cancelling !== null}
        title={t("myRequests.cancelTitle")}
        onClose={() => setCancelling(null)}
        pending={busy}
        dirty={cancelReason.trim() !== ""}
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" data-modal-cancel onClick={() => setCancelling(null)} disabled={busy}>
              {t("approvals.common.close")}
            </Button>
            <Button type="button" onClick={cancel} loading={busy} data-testid="mr-cancel-confirm">
              {t("approvals.common.cancelRequest")}
            </Button>
          </div>
        }
      >
        <p className="mb-3 text-sm text-foreground">{t("myRequests.cancelBody")}</p>
        <TextAreaField id="mr-cancel-reason" required={Boolean((cancelling?.leave?.actions ?? cancelling?.permission?.actions)?.cancellation_requires_reason)} label={(cancelling?.leave?.actions ?? cancelling?.permission?.actions)?.cancellation_requires_reason ? t("approvals.common.reason") : `${t("approvals.common.reason")} (${t("approvals.common.optional")})`} value={cancelReason} onChange={setCancelReason} maxLength={1000} />
      </Modal>
    </div>
  );
}

function NewRequest({ kind, canManageLeaveTypes, onClose, onDone }: { kind: Kind; canManageLeaveTypes: boolean; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const submitting = useRef(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  /* One message per rejected field: a project error is never painted under the leave type, and the reverse. */
  const [fieldErr, setFieldErr] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<RoutingPreview | null>(null);
  const [previewErr, setPreviewErr] = useState(false);
  const [alts, setAlts] = useState<Record<number, string>>({});

  const [leaveType, setLeaveType] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [project, setProject] = useState("");
  const [reason, setReason] = useState("");
  const [substitute, setSubstitute] = useState("");

  const [permType, setPermType] = useState("normal");
  const [date, setDate] = useState("");
  const [from, setFrom] = useState("10:00");
  const [to, setTo] = useState("11:00");
  const [hours, setHours] = useState("1");

  const { data: leaveTypes, failed: leaveTypesFailed } = useLoad<Page<LeaveTypeRow>>(kind === "leave" ? "leave-types" : null, 0);
  /* Both request kinds may name a project: a permission's project step resolves exactly as a leave's does. */
  const { data: projects, failed: projectsFailed } = useLoad<{ data: { id: number; name: string }[] }>("me/projects", 0);
  /* A failed prerequisite must not look like "no leave types" or "no project": the form cannot be submitted truthfully. */
  const prerequisiteFailed = (kind === "leave" ? leaveTypesFailed : null) ?? projectsFailed;
  const day = kind === "leave" ? start : date;
  const { data: candidates, failed: candidatesFailed } = useLoad<Candidates>(`approver-candidates${day ? `?date=${day}` : ""}`, 0);
  const projectOptions = preview?.projects ?? projects?.data ?? [];
  /* A single eligible project that must be named is chosen for the requester. */
  const [autoProject, setAutoProject] = useState("");
  const projectValue = project !== "" ? project : autoProject;
  const previewKey = [kind, day, projectValue, substitute].join("|");
  const [loadedPreviewKey, setLoadedPreviewKey] = useState("");
  const previewCurrent = loadedPreviewKey === previewKey;
  /* Sticky: once chosen for the requester it stays until the eligible projects change, so the preview and the submission
     always use the same project (a preview that included it must not flip the choice back off). */

  /* The preview is re-read whenever an input the resolver depends on changes. It never saves anything. */
  useEffect(() => {
    let live = true;
    const query = new URLSearchParams({ request_type: kind });
    if (day) query.set("date", day);
    /* The preview must use the project the submission will use, including a single project chosen for the requester. */
    if (projectValue) query.set("project_id", projectValue);
    if (kind === "leave" && substitute) query.set("substitute_employee_id", substitute);
    apCall("GET", `routing-preview?${query}`).then((r) => {
      if (!live) return;
      if (r.ok) {
        const data = (r.data as RoutingPreview) ?? null;
        setPreview(data);
        setLoadedPreviewKey(previewKey);
        setPreviewErr(false);
        const eligible = data?.projects ?? [];
          if (project !== "" && !eligible.some((p) => String(p.id) === project)) setProject("");
          setAutoProject(data?.project_approval_mandatory === true && eligible.length === 1 ? String(eligible[0].id) : "");
      } else {
        setPreview(null);
        setPreviewErr(true);
      }
    });
    return () => {
      live = false;
    };
  }, [kind, day, project, projectValue, substitute, previewKey]);

  async function submit() {
    if (submitting.current || busy || prerequisitePending || candidatesFailed || previewErr || !previewCurrent || !preview || (preview.project_approval_mandatory && projectValue === "")) return;
    if (prerequisiteFailed) {
      setErr(prerequisiteFailed);
      return;
    }
    setErr(null);
    setFieldErr({});
    submitting.current = true;
    setBusy(true);
    const alternatives = Object.entries(alts)
      .filter(([, value]) => value !== "")
      .map(([step, value]) => ({ step_order: Number(step), employee_id: Number(value) }));

    const body = kind === "leave"
      ? {
          leave_type_id: leaveType === "" ? null : Number(leaveType),
          start_date: start,
          end_date: end,
          project_id: projectValue === "" ? null : Number(projectValue),
          reason: reason.trim() === "" ? null : reason.trim(),
          substitute_employee_id: substitute === "" ? null : Number(substitute),
          alternative_approvers: alternatives,
        }
      : {
          type: permType,
          project_id: projectValue === "" ? null : Number(projectValue),
          date,
          start_time: from,
          end_time: to,
          duration_hours: Number(hours),
          reason: reason.trim() === "" ? null : reason.trim(),
          alternative_approvers: alternatives,
        };

    const r = await apCall("POST", kind === "leave" ? "leave-requests" : "permission-requests", body);
    submitting.current = false;
    setBusy(false);
    if (r.ok) {
      onDone();
      return;
    }
    setFieldErr(fieldKeys(r));
    setErr(apErrorKey(r));
  }

  const needsSubstitute = preview?.substitute_required === true;
  /* Administrative routing never asks a project manager, so the project is not a question for that employee. */
  const showProject = preview?.classification !== "administrative" && projectOptions.length > 0;
  const noLeaveTypes = kind === "leave" && !leaveTypesFailed && leaveTypes !== null && (leaveTypes?.data ?? []).length === 0;
  const prerequisitePending = (kind === "leave" && leaveTypes === null && !leaveTypesFailed) || (projects === null && !projectsFailed);


  return (
    <Modal
      open
      title={kind === "leave" ? t("myRequests.newLeave") : t("myRequests.newPermission")}
      onClose={onClose}
      pending={busy}
      dirty
      footer={
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" data-modal-cancel onClick={onClose} disabled={busy}>
            {t("approvals.common.cancel")}
          </Button>
          <Button type="button" onClick={submit} loading={busy} disabled={noLeaveTypes || prerequisitePending || Boolean(prerequisiteFailed) || Boolean(candidatesFailed) || previewErr || !previewCurrent || !preview || Boolean(preview.project_approval_mandatory && projectValue === "")} data-testid="mr-submit">
            {t("approvals.common.submit")}
          </Button>
        </div>
      }
    >
      <div className="grid gap-3">
        <ErrBox k={err ?? prerequisiteFailed ?? candidatesFailed} />
        {noLeaveTypes ? (
          <div className="rounded-lg border border-border bg-surface-muted p-3 text-sm" data-testid="nr-no-leave-types">
            <p className="font-semibold text-foreground">{t("myRequests.noLeaveTypes")}</p>
            <p className="mt-1 text-foreground-muted">{canManageLeaveTypes ? t("myRequests.noLeaveTypesAdmin") : t("myRequests.noLeaveTypesStaff")}</p>
            {canManageLeaveTypes ? (
              <Link href="/leave-types" className="mt-2 inline-block font-semibold text-brand-accent underline" data-testid="nr-leave-types-link">
                {t("myRequests.noLeaveTypesLink")}
              </Link>
            ) : null}
          </div>
        ) : null}
        {kind === "leave" ? (
          <>
            <SelectField
              id="nr-leave-type"
              label={t("myRequests.leaveType")}
              required
              value={leaveType}
              error={fieldErr.leave_type_id ? t(fieldErr.leave_type_id) : null}
              onChange={setLeaveType}
              options={[{ value: "", label: t("myRequests.chooseLeaveType") }, ...(leaveTypes?.data ?? []).map((lt) => ({ value: String(lt.id), label: lt.name }))]}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField id="nr-start" label={t("myRequests.startDate")} type="date" required value={start} onChange={(value) => { setStart(value); setProject(""); setAutoProject(""); setAlts({}); }} error={fieldErr.start_date ? t(fieldErr.start_date) : null} />
              <TextField id="nr-end" label={t("myRequests.endDate")} type="date" required value={end} onChange={setEnd} error={fieldErr.end_date ? t(fieldErr.end_date) : null} />
            </div>
          </>
        ) : (
          <>
            <SelectField
              id="nr-perm-type"
              label={t("myRequests.permissionType")}
              required
              value={permType}
              error={fieldErr.type ? t(fieldErr.type) : null}
              onChange={setPermType}
              options={["normal", "deduction", "compensatory"].map((v) => ({ value: v, label: t(`myRequests.permissionTypes.${v}`) }))}
            />
            <TextField id="nr-date" label={t("approvals.common.date")} type="date" required value={date} onChange={(value) => { setDate(value); setProject(""); setAutoProject(""); setAlts({}); }} error={fieldErr.date ? t(fieldErr.date) : null} />
            <div className="grid gap-3 sm:grid-cols-3">
              <TextField id="nr-from" label={t("approvals.common.startTime")} type="time" required value={from} onChange={setFrom} error={fieldErr.start_time ? t(fieldErr.start_time) : null} />
              <TextField id="nr-to" label={t("approvals.common.endTime")} type="time" required value={to} onChange={setTo} error={fieldErr.end_time ? t(fieldErr.end_time) : null} />
              <TextField id="nr-hours" label={t("approvals.common.duration")} type="number" required value={hours} onChange={setHours} error={fieldErr.duration_hours ? t(fieldErr.duration_hours) : null} />
            </div>
          </>
        )}

        {/* Shown only where the route can use it: project based routing, and an employee with a project to name. */}
        {showProject ? (
          <div>
            <SelectField
              id="nr-project"
              label={t("myRequests.project")}
              required={preview?.project_approval_mandatory === true}
              value={projectValue}
              error={fieldErr.project_id ? t(fieldErr.project_id) : null}
              onChange={setProject}
              options={[
                ...(preview?.project_approval_mandatory === true ? [{ value: "", label: t("myRequests.chooseProject") }] : [{ value: "", label: t("myRequests.noProject") }]),
                ...projectOptions.map((p) => ({ value: String(p.id), label: p.name })),
              ]}
            />
            <p className="mt-1 text-xs text-foreground-muted">{t("myRequests.projectHint")}</p>
          </div>
        ) : null}

        <TextAreaField id="nr-reason" label={`${t("approvals.common.reason")} (${t("approvals.common.optional")})`} value={reason} onChange={setReason} maxLength={1000} error={fieldErr.reason ? t(fieldErr.reason) : null} />

        <div className="rounded-lg border border-border p-3">
          <p className="text-sm font-semibold text-foreground">{t("myRequests.routing")}</p>
          <p className="mb-2 text-xs text-foreground-muted">{t("myRequests.routingHint")}</p>
          {previewErr ? <p className="text-xs text-foreground-muted">{t("myRequests.routingUnavailable")}</p> : null}
          {preview && !preview.configured ? <p className="mb-2 text-xs text-foreground-muted">{t("myRequests.noRoute")}</p> : null}
          <ol className="grid gap-1 text-sm">
            {(preview?.steps ?? []).map((step, index) => (
              <li key={step.step_order} className="rounded border border-border px-2 py-1" data-testid={`nr-step-${step.step_order}`}>
                <span className="font-semibold">{index + 1}. </span>
                {step.approver ? step.approver.name : t("approvalCenter.noApprover")}
                <span className="text-xs text-foreground-muted"> · {t(SOURCE_KEY(step.source))}</span>
                {step.issue ? <span className="block text-xs text-amber-700 dark:text-amber-400">{t(ISSUE_KEY(step.issue))}</span> : null}
                {step.allow_alternative && step.status !== "resolved" ? (
                  <div className="mt-1">
                    <SelectField
                      id={`nr-alt-${step.step_order}`}
                      label={t("myRequests.alternativeFor", { n: index + 1 })}
                      value={alts[step.step_order] ?? ""}
                      error={fieldErr.alternative_approvers ? t(fieldErr.alternative_approvers) : null}
                      onChange={(v) => setAlts((m) => ({ ...m, [step.step_order]: v }))}
                      options={[
                        { value: "", label: t("myRequests.keepDefault") },
                        ...(candidates?.approvers ?? []).map((c) => ({ value: String(c.id), label: c.name })),
                      ]}
                    />
                  </div>
                ) : null}
              </li>
            ))}
          </ol>
          {needsSubstitute ? (
            <div className="mt-2">
              <SelectField
                id="nr-substitute"
                label={t("myRequests.substitute")}
                value={substitute}
                error={fieldErr.substitute_employee_id ? t(fieldErr.substitute_employee_id) : null}
                onChange={setSubstitute}
                options={[{ value: "", label: t("myRequests.noSubstitute") }, ...(candidates?.colleagues ?? []).map((c) => ({ value: String(c.id), label: c.name }))]}
              />
              <p className="mt-1 text-xs text-foreground-muted">{t("myRequests.substituteHint")}</p>
            </div>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}
