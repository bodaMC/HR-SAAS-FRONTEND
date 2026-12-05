"use client";
/**
 * Phase 4.1.C: Approval Workflow Settings.
 *
 * The screen edits a draft only. Nothing is sent until the tenant confirms the save dialog, and a saved route
 * affects new submissions only: requests already in progress keep the steps they were created with.
 */
import { useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n/client";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { CheckboxField, SelectField, TextField } from "@/components/ui/form-controls";
import { apCall, apErrorKey, CONDITION_KEY, SOURCE_KEY } from "@/lib/approvals/client";
import { CONDITIONS, STEP_SOURCES, type ApprovalRoute, type ExemptLeaveType, type RouteConfig, type RouteStep, type RouteType } from "@/lib/approvals/types";
import { classificationOfMode, classifyFromSteps, MODES, modeSteps, type Classification, type RoutingMode } from "@/lib/approvals/modes";
import { Card, ErrBox, OkBox, useLoad } from "@/components/approvals/shared";

interface Draft {
  source: string;
  conditions: string[];
  allow_alternative: boolean;
  position_id: number | null;
  employee_id: number | null;
}

const fromRoute = (route: ApprovalRoute | undefined): Draft[] =>
  (route?.steps ?? []).map((step: RouteStep) => ({
    source: step.source,
    conditions: step.conditions.length > 0 ? step.conditions : ["always"],
    allow_alternative: step.allow_alternative,
    position_id: step.position?.id ?? null,
    employee_id: step.employee?.id ?? null,
  }));

/** The mode a draft corresponds to: the same shape comparison the backend uses, so the two never disagree. */
const shape = (steps: { source: string; conditions: string[] }[]) => steps.map((s) => `${s.source}:${[...s.conditions].sort().join("|")}`).join(",");
function detectMode(steps: Draft[], requestType: string): RoutingMode {
  for (const mode of MODES) {
    const canonical = modeSteps(mode, requestType);
    if (canonical && shape(canonical) === shape(steps)) return mode;
  }
  return "custom";
}

export function WorkflowSettings({ canManage }: { canManage: boolean }) {
  const { t } = useI18n();
  const [tick, setTick] = useState(0);
  const [archived, setArchived] = useState(false);
  const [retireReason, setRetireReason] = useState("");
  const [retirePreview, setRetirePreview] = useState<{ route_id: number; preview_fingerprint: string; steps_preserved: number } | null>(null);
  const { data: config, failed } = useLoad<RouteConfig>("approval-routes", tick);
  const [type, setType] = useState<RouteType | null>(null);
  /* "" is the company default; a department id is an override for that department only. */
  const [scope, setScope] = useState("");
  const [classification, setClassification] = useState<Classification | null>(null);
  const [draft, setDraft] = useState<Draft[]>([]);
  const [reminders, setReminders] = useState(true);
  const [after, setAfter] = useState("24");
  const [repeat, setRepeat] = useState("24");
  const [generated, setGenerated] = useState(false);
  const [suggest, setSuggest] = useState<{ steps: Draft[]; coverage: Record<string, unknown> | null; diagnostics: { code?: string; count?: number | null }[] } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  /* Phase 4.1 correction: the designated-approver picker searches the whole tenant, not a fixed first page. */
  const [empQuery, setEmpQuery] = useState<Record<number, string>>({});
  const [empHits, setEmpHits] = useState<Record<number, { id: number; name: string; employee_number: string | null }[]>>({});
  const [empTotal, setEmpTotal] = useState<Record<number, number>>({});
  const [execBusy, setExecBusy] = useState<number | null>(null);
  /* UAT-17: which leave types skip the substitute step. null means "not saved yet", so the product default applies. */
  const [exempt, setExempt] = useState<number[] | null>(null);
  const { data: leaveTypesPage } = useLoad<{ data: ExemptLeaveType[] }>(type === "leave" ? "leave-types" : null, 0);

  const routeAt = (routes: ApprovalRoute[] | undefined, requestType: string | null, dept: string) =>
    routes?.find((r) => r.request_type === requestType && (r.department_id ?? null) === (dept === "" ? null : Number(dept)));
  const route = useMemo(() => routeAt(config?.routes, type, scope), [config, type, scope]);
  /* The list that currently applies: what the tenant saved, or the product default the backend reports. */
  const exemptDefault = useMemo(
    () => (route?.substitute_exempt_leave_types_effective ?? []).map((row) => row.id),
    [route],
  );

  /* Selecting a type loads its saved route (or an empty draft) and clears any suggestion. It runs from the click,
   * not from an effect, so a reload after saving never overwrites what the tenant just edited. */
  function selectType(next: RouteType, dept = "") {
    /* A department without its own route starts from the company default it currently follows. */
    const saved = routeAt(config?.routes, next, dept) ?? (dept !== "" ? routeAt(config?.routes, next, "") : undefined);
    setType(next);
    setScope(dept);
    setClassification(saved?.classification ?? null);
    setDraft(fromRoute(saved));
    setExempt(saved?.substitute_exempt_leave_type_ids ?? null);
    setReminders(saved?.reminders_enabled ?? true);
    setAfter(String(saved?.reminder_after_hours ?? 24));
    setRepeat(String(saved?.reminder_repeat_hours ?? 24));
    setSuggest(null);
    setGenerated(false);
    setErr(null);
    setOk(null);
  }

  if (failed) return <ErrBox k={failed} />;
  if (!config) return <p className="text-sm text-foreground-muted">{t("approvals.common.loading")}</p>;

  const isExecutive = type === "executive_leave";
  const routed = type === "leave" || type === "permission";
  const mode: RoutingMode = detectMode(draft, type ?? "leave");
  const effectiveClassification: Classification = classificationOfMode(mode) ?? classification ?? classifyFromSteps();
  const hasProjectStep = draft.some((s) => s.source === "project_manager");
  const manage = canManage && config.can_manage;
  const sources = config.sources.length > 0 ? config.sources : [...STEP_SOURCES];
  const conditions = config.conditions.length > 0 ? config.conditions : [...CONDITIONS];

  const patch = (index: number, change: Partial<Draft>) =>
    setDraft((rows) => rows.map((row, i) => (i === index ? { ...row, ...change } : row)));
  const move = (index: number, delta: number) =>
    setDraft((rows) => {
      const next = [...rows];
      const to = index + delta;
      if (to < 0 || to >= next.length) return rows;
      [next[index], next[to]] = [next[to], next[index]];
      return next;
    });

  /* The same checks the backend applies, run before the dialog so the tenant is not asked to confirm a save that
   * would be refused. The backend still validates: this is a convenience, not the authority. */
  function localError(): string | null {
    if (!type) return null;
    if (isExecutive) return draft.length > 0 ? "approvals.err.executive_leave_has_no_steps" : null;
    if (draft.length === 0) return "approvals.err.steps_required";
    if (routed && effectiveClassification === "project_based" && !hasProjectStep) return "workflowSettings.needsProjectStep";
    if (routed && effectiveClassification === "administrative" && hasProjectStep) return "workflowSettings.noProjectStepAllowed";
    for (const step of draft) {
      if (step.source === "executive_position" && !step.position_id) return "approvals.err.position_required";
      if (step.source === "designated_approver" && !step.employee_id) return "approvals.err.employee_required";
      if (step.source === "substitute" && type !== "leave") return "approvals.err.substitute_not_allowed";
      if (step.conditions.length === 0) return "approvals.err.conditions_invalid";
    }
    return null;
  }

  async function searchEmployees(index: number, q: string) {
    setEmpQuery((rows) => ({ ...rows, [index]: q }));
    const term = q.trim();
    if (term.length < 2) {
      setEmpHits((rows) => ({ ...rows, [index]: [] }));
      setEmpTotal((rows) => ({ ...rows, [index]: 0 }));
      return;
    }
    const r = await apCall("GET", `approval-routes/employees?q=${encodeURIComponent(term)}`);
    if (!r.ok) return;
    const body = (r.data ?? {}) as { total?: number; employees?: { id: number; name: string; employee_number: string | null }[] };
    setEmpHits((rows) => ({ ...rows, [index]: body.employees ?? [] }));
    setEmpTotal((rows) => ({ ...rows, [index]: body.total ?? 0 }));
  }

  /* Executive leave is recorded on behalf of a designated position, so the position is configured here. */
  async function toggleExecutive(positionId: number, enabled: boolean) {
    setExecBusy(positionId);
    setErr(null);
    setOk(null);
    const r = await apCall("PUT", `approval-workflows/executive-leave/${positionId}`, { enabled });
    setExecBusy(null);
    if (r.ok) {
      setOk("workflowSettings.executiveSaved");
      setTick((n) => n + 1);
    } else {
      setErr(apErrorKey(r));
    }
  }

  async function generate() {
    if (!type) return;
    setErr(null);
    setOk(null);
    const r = await apCall("GET", `approval-routes/suggest?request_type=${type}`);
    if (!r.ok) {
      setErr(apErrorKey(r));
      return;
    }
    const body = (r.data ?? {}) as { steps?: (Draft & { position_id?: number | null })[]; coverage?: Record<string, unknown>; diagnostics?: { code?: string; count?: number | null }[] };
    setSuggest({
      steps: (body.steps ?? []).map((step) => ({
        source: step.source,
        conditions: step.conditions?.length ? step.conditions : ["always"],
        allow_alternative: step.allow_alternative !== false,
        position_id: step.position_id ?? null,
        employee_id: step.employee_id ?? null,
      })),
      coverage: body.coverage ?? null,
      diagnostics: body.diagnostics ?? [],
    });
  }

  function applySuggestion() {
    if (!suggest) return;
    setDraft(suggest.steps);
    setGenerated(true);
    setSuggest(null);
  }

  async function save() {
    if (!type) return;
    setBusy(true);
    setErr(null);
    const r = await apCall("PUT", `approval-routes/${type}`, {
      confirm: true,
      ...(routed ? { classification: effectiveClassification, department_id: scope === "" ? null : Number(scope) } : {}),
      source: generated ? "generated" : "manual",
      ...(type === "leave" ? { substitute_exempt_leave_type_ids: exempt ?? exemptDefault } : {}),
      reminders_enabled: reminders,
      reminder_after_hours: Number(after),
      reminder_repeat_hours: Number(repeat),
      steps: isExecutive ? [] : draft.map((step) => ({
        source: step.source,
        conditions: step.conditions,
        allow_alternative: step.allow_alternative,
        position_id: step.position_id,
        employee_id: step.employee_id,
      })),
    });
    setBusy(false);
    setConfirming(false);
    if (r.ok) {
      setOk("workflowSettings.saved");
      setTick((n) => n + 1);
    } else {
      setErr(apErrorKey(r));
    }
  }

  /* The saved first page plus anything the search found, deduplicated by employee id. */
  function employeeOptions(index: number) {
    const saved = config?.employees ?? [];
    const seen = new Set(saved.map((e) => e.id));
    const hits = (empHits[index] ?? []).filter((e) => !seen.has(e.id));
    return [...saved, ...hits].map((e) => ({
      value: String(e.id),
      label: e.employee_number ? `${e.name} (${e.employee_number})` : e.name,
    }));
  }

  const exemptChecked = exempt ?? exemptDefault;
  const toggleExempt = (id: number, on: boolean) =>
    setExempt((rows) => {
      const base = rows ?? exemptDefault;
      return on ? [...new Set([...base, id])] : base.filter((row) => row !== id);
    });
  const blocked = localError();
  const coverage = suggest?.coverage as { employees?: number; fully_resolvable?: number } | null;

  async function retire(confirm = false) {
    if (!route?.id) return;
    setBusy(true); setErr(null);
    const result = await apCall("POST", `approval-routes/${route.id}/retire`, { reason: retireReason, confirm,
      ...(confirm && retirePreview ? { preview_fingerprint: retirePreview.preview_fingerprint } : {}) });
    setBusy(false);
    if (!result.ok) { setErr(apErrorKey(result)); return; }
    if (!confirm) setRetirePreview((result.data as { data: NonNullable<typeof retirePreview> }).data);
    else { setRetirePreview(null); setType(null); setTick(n => n + 1); }
  }

  if (archived) return <div className="grid gap-3" data-testid="wf-archive">
    <Button variant="ghost" onClick={() => setArchived(false)}>{t("balancePolicies.v7.workflowCurrent")}</Button>
    <h2>{t("balancePolicies.v7.workflowArchive")}</h2>
    {(config.archived_routes ?? []).map(row => <Card key={row.id} title={t(`workflowSettings.typeNames.${row.request_type}`)}>
      <p><bdi>#{row.id} · {row.retired_at?.slice(0, 10)}</bdi></p>
      <p>{row.department_id ? config.departments?.find(d => d.id === row.department_id)?.name : t("workflowSettings.scopeDefault")}</p>
      <ol>{row.steps.map(step => <li key={step.step_order}>{t(SOURCE_KEY(step.source))}</li>)}</ol>
    </Card>)}
  </div>;

  return (
    <div className="grid gap-4 lg:grid-cols-[16rem_1fr]" data-testid="workflow-settings">
      <Card title={t("workflowSettings.types")}>
        <ul className="grid gap-1">
          {config.request_types.map((row) => (
            <li key={row.type}>
              <button
                type="button"
                onClick={() => selectType(row.type as RouteType)}
                data-testid={`wf-type-${row.type}`}
                aria-pressed={type === row.type}
                className={`w-full rounded-lg px-3 py-2 text-start text-sm ${type === row.type ? "bg-surface-muted font-semibold text-foreground" : "text-foreground-muted hover:bg-surface-muted"}`}
              >
                <span className="block">{t(`workflowSettings.typeNames.${row.type}`)}</span>
                <span className="block text-[11px] text-foreground-muted">
                  {row.configured ? t("workflowSettings.configured") : t("workflowSettings.notConfigured")}
                  {row.live ? "" : ` · ${t("workflowSettings.notLive")}`}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </Card>

      <div className="grid gap-4">
        <h2>{t("balancePolicies.v7.workflowCurrent")}</h2>
        <Button variant="ghost" onClick={() => setArchived(true)}>{t("balancePolicies.v7.workflowArchive")}</Button>
        <ErrBox k={err} />
        <OkBox k={ok} testid="wf-saved" />
        {manage && route?.id ? <section className="grid gap-2 rounded-lg border border-border p-3">
          <p>{t("balancePolicies.v7.retirementNote")}</p>
          <TextField id="wf-retire-reason" label={t("balancePolicies.v7.retirementReason")} value={retireReason} onChange={value => { setRetireReason(value); setRetirePreview(null); }} />
          <Button variant="ghost" disabled={busy || retireReason.trim().length < 5} onClick={() => void retire()}>{t("balancePolicies.v7.retireRoute")}</Button>
          {retirePreview?.route_id === route.id ? <Button disabled={busy} onClick={() => void retire(true)}>{t("balancePolicies.v7.confirmRetirement")} · {retirePreview.steps_preserved}</Button> : null}
        </section> : null}
        {!type ? (
          <Card>
            <p className="text-sm text-foreground-muted">{t("workflowSettings.selectType")}</p>
          </Card>
        ) : (
          <>
            {routed ? (
              <Card title={t("workflowSettings.scope")} testid="wf-routing">
                <div className="grid gap-3 sm:grid-cols-2">
                  <SelectField
                    id="wf-scope"
                    label={t("workflowSettings.scope")}
                    value={scope}
                    onChange={(v) => selectType(type as RouteType, v)}
                    options={[
                      { value: "", label: t("workflowSettings.scopeDefault") },
                      ...(config.departments ?? []).map((d) => ({
                        value: String(d.id),
                        label: routeAt(config.routes, type, String(d.id)) ? `${d.name} (${t("workflowSettings.overrideTag")})` : d.name,
                      })),
                    ]}
                  />
                  <SelectField
                    id="wf-mode"
                    label={t("workflowSettings.mode")}
                    value={mode}
                    disabled={!manage}
                    onChange={(v) => {
                      const next = modeSteps(v as RoutingMode, type ?? "leave");
                      if (next) {
                        setDraft(next);
                        setClassification(classificationOfMode(v as RoutingMode));
                      }
                    }}
                    options={MODES.filter((m) => (m !== "custom" || mode === "custom") && modeSteps(m, type ?? "leave") !== null || m === "custom" && mode === "custom").map((m) => ({ value: m, label: t(`workflowSettings.modes.${m}`) }))}
                  />
                </div>
                {scope !== "" ? (
                  <p className="mt-2 text-xs text-foreground-muted" data-testid="wf-scope-note">
                    {route ? t("workflowSettings.hasOverride") : t("workflowSettings.inheritsDefault")}
                  </p>
                ) : null}
                <div className="mt-3">
                  {mode === "custom" ? (
                    <SelectField
                      id="wf-classification"
                      label={t("workflowSettings.classification")}
                      value={effectiveClassification}
                      disabled={!manage}
                      onChange={(v) => setClassification(v as Classification)}
                      options={(["administrative", "project_based"] as Classification[]).map((c) => ({ value: c, label: t(`workflowSettings.classifications.${c}`) }))}
                    />
                  ) : (
                    <p className="text-sm text-foreground" data-testid="wf-classification-text">
                      <span className="font-medium">{t("workflowSettings.classification")}: </span>
                      {t(`workflowSettings.classifications.${effectiveClassification}`)}
                    </p>
                  )}
                  <p className="mt-1 text-xs text-foreground-muted">{t("workflowSettings.classificationHint")}</p>
                </div>
              </Card>
            ) : null}
            <Card title={t("workflowSettings.steps")}>
              {!route && !generated ? <p className="mb-3 text-sm text-foreground-muted">{t("workflowSettings.unconfigured")}</p> : null}
              {isExecutive ? (
                <div data-testid="wf-executive-positions">
                  <p className="mb-3 text-sm text-foreground-muted">{t("workflowSettings.executiveLeave")}</p>
                  <p className="mb-2 text-xs text-foreground-muted">{t("workflowSettings.executivePositionsHint")}</p>
                  <ul className="grid gap-2">
                    {config.positions.map((position) => (
                      <li key={position.id} data-testid={`wf-exec-row-${position.id}`} className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2">
                        <span className="text-sm text-foreground">{position.title}</span>
                        <CheckboxField
                          id={`wf-exec-${position.id}`}
                          label={t("workflowSettings.executiveRecording")}
                          checked={position.executive_leave_recording === true}
                          disabled={!manage || execBusy === position.id}
                          onChange={(checked) => toggleExecutive(position.id, checked)}
                        />
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {!isExecutive && draft.length === 0 ? <p className="text-sm text-foreground-muted">{t("workflowSettings.noSteps")}</p> : null}
              <ol className="grid gap-3">
                {draft.map((step, index) => (
                  <li key={index} className="rounded-lg border border-border p-3" data-testid={`wf-step-${index}`}>
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-foreground">{t("workflowSettings.stepN", { n: index + 1 })}</span>
                      {manage ? (
                        <span className="flex gap-1">
                          <Button type="button" variant="ghost" className="h-8 px-2" onClick={() => move(index, -1)} disabled={index === 0} aria-label={t("approvals.common.moveUp")}>
                            ↑
                          </Button>
                          <Button type="button" variant="ghost" className="h-8 px-2" onClick={() => move(index, 1)} disabled={index === draft.length - 1} aria-label={t("approvals.common.moveDown")}>
                            ↓
                          </Button>
                          <Button type="button" variant="ghost" className="h-8 px-2" onClick={() => setDraft((rows) => rows.filter((_, i) => i !== index))}>
                            {t("approvals.common.remove")}
                          </Button>
                        </span>
                      ) : null}
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <SelectField
                        id={`wf-source-${index}`}
                        label={t("workflowSettings.source")}
                        value={step.source}
                        disabled={!manage}
                        onChange={(v) => patch(index, { source: v, position_id: null, employee_id: null })}
                        options={sources.map((s) => ({ value: s, label: t(SOURCE_KEY(s)) }))}
                      />
                      {step.source === "executive_position" ? (
                        <SelectField
                          id={`wf-position-${index}`}
                          label={t("workflowSettings.position")}
                          value={step.position_id ? String(step.position_id) : ""}
                          disabled={!manage}
                          onChange={(v) => patch(index, { position_id: v === "" ? null : Number(v) })}
                          options={[{ value: "", label: t("workflowSettings.choosePosition") }, ...config.positions.map((p) => ({ value: String(p.id), label: p.title }))]}
                        />
                      ) : null}
                      {step.source === "designated_approver" ? (
                        <SelectField
                          id={`wf-employee-${index}`}
                          label={t("workflowSettings.employee")}
                          value={step.employee_id ? String(step.employee_id) : ""}
                          disabled={!manage}
                          onChange={(v) => patch(index, { employee_id: v === "" ? null : Number(v) })}
                          options={[
                            { value: "", label: t("workflowSettings.chooseEmployee") },
                            ...employeeOptions(index),
                          ]}
                        />
                      ) : null}
                      {step.source === "designated_approver" ? (
                        <div className="sm:col-span-2">
                          <TextField
                            id={`wf-employee-search-${index}`}
                            label={t("workflowSettings.searchEmployee")}
                            value={empQuery[index] ?? ""}
                            onChange={(v) => searchEmployees(index, v)}
                          />
                          {empQuery[index] && (empQuery[index] ?? "").trim().length >= 2 ? (
                            <p className="mt-1 text-xs text-foreground-muted" data-testid={`wf-employee-total-${index}`}>
                              {t("workflowSettings.searchResults", { shown: employeeOptions(index).length, total: empTotal[index] ?? 0 })}
                            </p>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                    <fieldset className="mt-3">
                      <legend className="mb-1 text-sm font-medium text-foreground">{t("workflowSettings.conditions")}</legend>
                      <div className="flex flex-wrap gap-3">
                        {conditions.map((condition) => (
                          <CheckboxField
                            key={condition}
                            id={`wf-cond-${index}-${condition}`}
                            label={t(CONDITION_KEY(condition))}
                            checked={step.conditions.includes(condition)}
                            disabled={!manage}
                            onChange={(on) =>
                              patch(index, {
                                conditions: on
                                  ? [...step.conditions.filter((c) => c !== "always" || condition === "always"), condition]
                                  : step.conditions.filter((c) => c !== condition),
                              })
                            }
                          />
                        ))}
                      </div>
                    </fieldset>
                    {/* Separated from the conditions: this is a requester option, not a condition on the step. */}
                    <div className="mt-3 border-t border-border pt-2">
                      <CheckboxField
                        id={`wf-alt-${index}`}
                        label={t("workflowSettings.allowAlternative")}
                        checked={step.allow_alternative}
                        disabled={!manage || step.source === "substitute"}
                        onChange={(on) => patch(index, { allow_alternative: on })}
                      />
                    </div>
                  </li>
                ))}
              </ol>
              {manage && !isExecutive ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button type="button" variant="ghost" onClick={() => setDraft((rows) => [...rows, { source: "direct_manager", conditions: ["always"], allow_alternative: true, position_id: null, employee_id: null }])} data-testid="wf-add-step">
                    {t("workflowSettings.addStep")}
                  </Button>
                  <Button type="button" variant="ghost" onClick={generate} data-testid="wf-generate">
                    {t("workflowSettings.generate")}
                  </Button>
                </div>
              ) : null}
              {!manage ? <p className="mt-3 text-xs text-foreground-muted">{t("workflowSettings.noPermission")}</p> : null}
            </Card>

            {suggest ? (
              <Card title={t("workflowSettings.generate")} testid="wf-suggestion">
                <p className="mb-2 text-sm text-foreground-muted">{t("workflowSettings.generated")}</p>
                <ol className="mb-3 grid gap-1 text-sm">
                  {suggest.steps.map((step, index) => (
                    <li key={index} className="rounded border border-border px-2 py-1">
                      <span className="font-semibold">{index + 1}. </span>
                      {t(SOURCE_KEY(step.source))}
                      {step.conditions.length > 0 && !step.conditions.includes("always") ? ` · ${step.conditions.map((c) => t(CONDITION_KEY(c))).join(", ")}` : ""}
                    </li>
                  ))}
                </ol>
                {coverage && typeof coverage.employees === "number" && typeof coverage.fully_resolvable === "number" ? (
                  <p className="mb-2 text-xs text-foreground-muted">{t("workflowSettings.coverage", { resolved: coverage.fully_resolvable, sampled: coverage.employees })}</p>
                ) : null}
                {suggest.diagnostics.length > 0 ? (
                  <div className="mb-3">
                    <p className="text-xs font-semibold text-foreground">{t("workflowSettings.diagnostics")}</p>
                    <ul className="mt-1 grid gap-1 text-xs text-foreground-muted">
                      {suggest.diagnostics.map((d, index) => (
                        <li key={index}>
                          {d.code ? t(`workflowSettings.diagCodes.${d.code}`) : ""}
                          {typeof d.count === "number" ? `: ${d.count}` : ""}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                <div className="flex gap-2">
                  <Button type="button" onClick={applySuggestion} data-testid="wf-apply-suggestion">
                    {t("workflowSettings.applySuggestion")}
                  </Button>
                  <Button type="button" variant="ghost" onClick={() => setSuggest(null)}>
                    {t("approvals.common.close")}
                  </Button>
                </div>
              </Card>
            ) : null}

            {type === "leave" ? (
              <Card title={t("workflowSettings.substituteScope")}>
                <p className="text-sm text-foreground-muted">{t("workflowSettings.substituteScopeNote")}</p>
                <div className="mt-3 grid gap-2">
                  {(leaveTypesPage?.data ?? []).map((row) => (
                    <CheckboxField
                      key={row.id}
                      id={`wf-exempt-${row.id}`}
                      label={row.name}
                      checked={exemptChecked.includes(row.id)}
                      disabled={!manage}
                      onChange={(on) => toggleExempt(row.id, on)}
                    />
                  ))}
                </div>
              </Card>
            ) : null}

            <Card title={t("workflowSettings.reminders")}>
              <div className="grid gap-3">
                <CheckboxField id="wf-reminders" label={t("workflowSettings.remindersEnabled")} checked={reminders} disabled={!manage} onChange={setReminders} />
                <div className="grid gap-3 sm:grid-cols-2">
                  <TextField id="wf-after" label={t("workflowSettings.reminderAfter")} type="number" value={after} onChange={setAfter} disabled={!manage || !reminders} />
                  <TextField id="wf-repeat" label={t("workflowSettings.reminderRepeat")} type="number" value={repeat} onChange={setRepeat} disabled={!manage || !reminders} />
                </div>
              </div>
              {manage ? (
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <Button type="button" disabled={blocked !== null} onClick={() => { setErr(null); setConfirming(true); }} data-testid="wf-save">
                    {t("workflowSettings.save")}
                  </Button>
                  {blocked ? <span className="text-xs text-danger">{t(blocked)}</span> : null}
                  {route?.updated_at ? <span className="text-xs text-foreground-muted">{t("workflowSettings.lastUpdated")}: {route.updated_at.slice(0, 10)}</span> : null}
                </div>
              ) : null}
            </Card>
          </>
        )}
      </div>

      <Modal
        open={confirming}
        title={t("workflowSettings.confirmTitle")}
        onClose={() => setConfirming(false)}
        pending={busy}
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" data-modal-cancel onClick={() => setConfirming(false)} disabled={busy}>
              {t("approvals.common.cancel")}
            </Button>
            <Button type="button" onClick={save} loading={busy} data-testid="wf-confirm">
              {t("approvals.common.confirm")}
            </Button>
          </div>
        }
      >
        <p className="text-sm text-foreground">{t("workflowSettings.confirmBody")}</p>
      </Modal>
    </div>
  );
}
