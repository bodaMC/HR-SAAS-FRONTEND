"use client";

import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n/client";
import { wpCall } from "@/lib/work-policies/client";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { CheckboxField, SelectField, TextAreaField, TextField } from "@/components/ui/form-controls";

type Rules = Record<string, unknown>;
type Preset = { id: number; key: string; name: string; name_ar: string | null; rules: Rules; is_active: boolean };
type Version = { id: number; effective_from: string; effective_to: string | null; cancelled_at: string | null; preset_version: number; policy_preset_id?: number; rules?: Rules };
type Catalog = { today: string; templates: Record<string, { name: string; name_ar: string; rules: Rules }>; presets: Preset[]; versions: Version[]; open_decisions: Record<string, string> };
type Preview = { impact?: Record<string, number>; changes?: Record<string, unknown>; preserved_conflicts?: string[] };
type EndImpact = { employee_id: number; year: number; affected_from: string; affected_to: string; imported_days: string };
type VersionPreview = { action: "correct" | "end"; impact?: Record<string, number>; coverage_gap?: boolean; review_required?: EndImpact[]; can_activate?: boolean; unchanged?: boolean };
const numeric = ["annual_first_year_days", "annual_standard_days", "annual_qualified_days", "casual_cap_days", "sick_annual_days", "sick_excess_factor", "annual_carry_limit_days", "annual_carry_expiry_months", "annual_saturday_threshold_workdays", "qualification_age_years", "qualification_insurance_years", "early_service_months", "regular_minutes", "other_permission_min_minutes", "compensatory_credit_factor", "compensatory_expiry_months", "compensatory_conversion_minutes"];
const modes = ["early_service_mode", "holiday_adjacency_mode", "insufficient_annual_mode", "casual_cap_mode", "ramadan_mode"];
const choices: Record<string, string[]> = { qualification_date_basis: ["explicit_qualification_date"], early_service_date_basis: ["requested_date", "submitted_date"], sick_grant_timing: ["calendar_segments", "annual_prorated"], sick_settlement_order: ["before_carryover"], special_day_basis: ["working", "calendar"], overtime_minutes_basis: ["approved_unpaid_raw_minutes"] };

choices.mixed_component_rule=["per_source_minimum"];

export function BalancePolicies({ manage }: { manage: boolean }) {
  const { t, locale } = useI18n();
  const [catalog, setCatalog] = useState<Catalog | null>(null), [tick, setTick] = useState(0);
  const [selected, setSelected] = useState<Preset | null>(null), [template, setTemplate] = useState("misrconsult");
  const [name, setName] = useState(""), [date, setDate] = useState(""), [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false), [err, setErr] = useState(false), [ok, setOk] = useState(false);
  const [validation, setValidation] = useState<Record<string, string[]>>({});
  const [notice, setNotice] = useState("saved");
  const [preview, setPreview] = useState<Preview | null>(null), [previewKind, setPreviewKind] = useState<"apply" | "upgrade" | null>(null);
  const [event, setEvent] = useState("");
  const [applyEnd,setApplyEnd]=useState("");
  const [retrospective,setRetrospective]=useState(false),[versionId,setVersionId]=useState(""),[endDate,setEndDate]=useState("");
  const [versionPreview, setVersionPreview] = useState<VersionPreview | null>(null);
  const [acknowledgeGap, setAcknowledgeGap] = useState(false);
  const [createdReviews, setCreatedReviews] = useState(0);
  const [archived, setArchived] = useState(false);
  const [policyView, setPolicyView] = useState("current");
  const [removal, setRemoval] = useState<{ action: string; policy_versions: number; preview_fingerprint: string } | null>(null);
  useEffect(() => {
    let live = true;
    wpCall("GET", "balance").then(r => { if (!live) return; if (r.ok) { setCatalog(r.data as Catalog); setErr(false); } else setErr(true); });
    return () => { live = false; };
  }, [tick]);
  function invalidate() { setPreview(null); setPreviewKind(null); setVersionPreview(null); setAcknowledgeGap(false); setCreatedReviews(0); setOk(false); }
  function change(key: string, value: unknown) { if (selected) setSelected({ ...selected, rules: { ...selected.rules, [key]: value } }); invalidate(); }
  async function run(path: string, body: unknown, method: "POST" | "PUT" = "POST") {
    if (busy) return null;
    setBusy(true); setErr(false); setOk(false); setValidation({});
    const result = await wpCall(method, path, body); setBusy(false);
    if (!result.ok) { setErr(true); setValidation(result.errors); return null; }
    if (!(typeof body === "object" && body !== null && "confirm" in body && body.confirm === false)) {
      setNotice(method === "PUT" ? "presetSaved" : /\/(apply|correct|end)$/.test(path) ? "policyUpdated" : "saved");
      setOk(true); setTick(n => n + 1);
    }
    return (result.data as { data: unknown }).data;
  }
  async function create(duplicate = false) {
    const key = `preset-${crypto.randomUUID()}`;
    const data = await run("balance/presets", { key, name: name.trim(), template_key: template, ...(duplicate && selected ? { duplicate_id: selected.id } : {}) });
    if (data) { setSelected(data as Preset); setName(""); invalidate(); }
  }
  async function save() {
    if (!selected) return;
    const result = await run(`balance/presets/${selected.id}`, { name: selected.name, name_ar: selected.name_ar, rules: selected.rules, is_active: selected.is_active }, "PUT");
    if (result) { setSelected(result as Preset); invalidate(); setOk(true); }
  }
  async function removePreset(confirm = false) {
    if (!selected) return;
    const result = await run(`balance/presets/${selected.id}/remove`, { reason, confirm,
      ...(confirm && removal ? { preview_fingerprint: removal.preview_fingerprint } : {}) });
    if (!result) return;
    if (confirm) { setSelected(null); setRemoval(null); invalidate(); setOk(true); }
    else { setRemoval(result as NonNullable<typeof removal>); setOk(false); }
  }
  async function inspect(kind: "apply" | "upgrade", confirm: boolean) {
    if (!selected) return;
    const result = await run(`balance/presets/${selected.id}/${kind}`, kind === "apply" ? { effective_from: date,effective_to:applyEnd||null, reason, confirm,retrospective } : { confirm });
    if (result && !confirm) { setPreview(result as Preview); setPreviewKind(kind); }
    if (result && confirm) { invalidate(); setOk(true); }
    if(result && confirm && kind==="upgrade"){
      const fresh=await wpCall("GET","balance");if(fresh.ok){const next=fresh.data as Catalog;setCatalog(next);setSelected(next.presets.find(p=>p.id===selected.id)??null);}
    }
  }
  async function inspectVersion(action:"correct"|"end",confirm=false){
    const result = await run(`balance/versions/${versionId}/${action}`, {
      preset_id: selected?.id, effective_to: endDate, reason, retrospective, confirm,
      ...(action === "end" && confirm ? { acknowledge_coverage_gap: acknowledgeGap } : {}),
    });
    if (result && !confirm) {
      setVersionPreview({ ...result as VersionPreview, action });
      setAcknowledgeGap(false);
      setOk(false);
    } else if (result) {
      invalidate(); setOk(true);
      setCreatedReviews((result as { review_item_ids?: number[] }).review_item_ids?.length ?? 0);
    }
  }
  if (!catalog) return err ? <Alert message={t("balancePolicies.failed")} /> : <p>{t("approvals.common.loading")}</p>;
  const grants = (selected?.rules.special_grants ?? {}) as Record<string, number>;
  const persisted = catalog.presets.find(p => p.id === selected?.id);
  const dirty = !!selected && JSON.stringify(selected) !== JSON.stringify(persisted);
  const windows = (selected?.rules.ramadan_windows ?? []) as { from: string; to: string }[];
  const label = (key: string) => key==="mixed_component_rule"?t("balancePolicies.tools.mixedRule"):t(`balancePolicies.fields.${key}`);
  const active = catalog.versions.find(v => !v.cancelled_at && v.effective_from.slice(0, 10) <= catalog.today && (!v.effective_to || v.effective_to.slice(0, 10) >= catalog.today));
  const activePreset = catalog.presets.find(p => p.id === active?.policy_preset_id);
  const visibleVersions = catalog.versions.filter(v => policyView === "archived" ? !!v.cancelled_at || (!!v.effective_to && v.effective_to.slice(0, 10) < catalog.today) : !v.cancelled_at && (policyView === "upcoming" ? v.effective_from.slice(0, 10) > catalog.today : v.effective_from.slice(0, 10) <= catalog.today && (!v.effective_to || v.effective_to.slice(0, 10) >= catalog.today)));
  return <div className="grid gap-4" data-testid="balance-policies">
    {err ? Object.keys(validation).length ? <div role="alert" className="text-danger">
      {Object.entries(validation).map(([field, codes]) => <p key={field}>
        {field.startsWith("rules.") ? label(field.slice(6).split(".")[0]) : field === "effective_from" || field === "effective_to" ? t("balancePolicies.effective") : t("balancePolicies.v7.checkInput")}
        {" · "}{t(codes.includes("expiry_unsupported") ? "balancePolicies.v7.expiryUnsupported" : "balancePolicies.v7.checkInput")}
      </p>)}
    </div> : <Alert message={t("balancePolicies.failed")} /> : null}
    {ok ? <p role="status" data-testid="bp-ok">{t(notice === "saved" ? "balancePolicies.saved" : `balancePolicies.v7.${notice}`)}</p> : null}
    <div data-testid="bp-active-summary" className="rounded-lg border border-border p-3">
      <p>{t("balancePolicies.v7.activePolicy")} {active ? <bdi>#{active.id} · {active.effective_from.slice(0,10)} → {active.effective_to?.slice(0,10) ?? "—"}</bdi> : t("balancePolicies.v7.noActivePolicy")}</p>
      {activePreset ? <p>{locale === "ar" ? (activePreset.name_ar || activePreset.name) : activePreset.name}</p> : null}
      <p className="text-xs text-foreground-muted" data-testid="preset-vs-active">{t("balancePolicies.v7.presetNote")}</p>
      {active?.rules ? <p className="text-sm text-foreground-muted">{label("annual_standard_days")} <bdi>{String(active.rules.annual_standard_days)}</bdi> · {label("regular_minutes")} <bdi>{String(active.rules.regular_minutes)}</bdi></p> : null}
    </div>
    <p className="text-sm text-foreground-muted">{t("balancePolicies.reference")}</p>
    <p className="text-sm"><a className="underline" href="/work-policies">{t("balancePolicies.v7.ramadanPath")}</a></p>
    {manage ? <section className="grid gap-3 rounded-xl border border-border bg-surface p-4 sm:grid-cols-2">
      <SelectField id="bp-template" label={t("balancePolicies.template")} value={template} onChange={setTemplate} options={Object.entries(catalog.templates).map(([value, row]) => ({ value, label: locale === "ar" ? row.name_ar : row.name }))} />
      <TextField id="bp-name" label={t("balancePolicies.name")} value={name} onChange={setName} />
      <Button type="button" onClick={() => void create()} disabled={busy || !name.trim()} data-testid="bp-create">{t("balancePolicies.create")}</Button>
      <Button type="button" variant="ghost" onClick={() => void create(true)} disabled={busy || !selected || !name.trim()}>{t("balancePolicies.duplicate")}</Button>
    </section> : null}
    <CheckboxField id="bp-archived" label={t("balancePolicies.v7.showArchived")} checked={archived} onChange={value => { setArchived(value); setSelected(null); setRemoval(null); invalidate(); }} />
    <SelectField id="bp-selected" label={t("balancePolicies.choose")} value={selected ? String(selected.id) : ""} onChange={id => { setSelected(catalog.presets.find(p => String(p.id) === id) ?? null); setRemoval(null); invalidate(); }} options={[{ value: "", label: t("balancePolicies.choose") }, ...catalog.presets.filter(p => archived ? !p.is_active : p.is_active).map(p => ({ value: String(p.id), label: locale === "ar" && p.name_ar ? p.name_ar : p.name }))]} />
    {manage ? <TextAreaField id="bp-reason" label={t("balancePolicies.reason")} required value={reason} onChange={value => { setReason(value); invalidate(); }} /> : null}
    {selected ? <section className="grid gap-4 rounded-xl border border-border bg-surface p-4">
      <TextField id="bp-edit-name" label={t("balancePolicies.name")} value={selected.name} onChange={value => setSelected({ ...selected, name: value })} disabled={!manage} />
      <CheckboxField id="bp-active" label={t("balancePolicies.active")} checked={selected.is_active} onChange={value => { setSelected({ ...selected, is_active: value }); invalidate(); }} disabled={!manage} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{numeric.map(key => <TextField key={key} id={`bp-${key}`} label={label(key)} type="number" value={selected.rules[key] === null ? "" : String(selected.rules[key])} onChange={value => change(key, value === "" ? null : value)} disabled={!manage} placeholder={t("balancePolicies.unlimited")} />)}</div>
      <p className="text-sm text-foreground-muted">{t("balancePolicies.v7.expiryUnsupported")}</p>
      <div className="grid gap-3 sm:grid-cols-2">{modes.map(key => <SelectField key={key} id={`bp-${key}`} label={label(key)} value={String(selected.rules[key])} onChange={value => change(key, value)} disabled={!manage} options={["disabled", "warning", "strict"].map(value => ({ value, label: t(`balancePolicies.${value}`) }))} />)}</div>
      <h2 className="font-semibold">{t("balancePolicies.open")}</h2>
      <div className="grid gap-3 sm:grid-cols-2">{Object.entries(choices).map(([key, options]) => <SelectField key={key} id={`bp-${key}`} label={label(key)} value={String(selected.rules[key] ?? "")} onChange={value => change(key, value || null)} disabled={!manage} options={[{ value: "", label: t("balancePolicies.undecided") }, ...options.map(value => ({ value, label: value === "per_source_minimum" ? t("balancePolicies.tools.minimums") : t(`balancePolicies.options.${value}`) }))]} />)}</div>

      <h2 className="font-semibold">{t("balancePolicies.special")}</h2>
      <SelectField id="bp-award-notices" label={label("notify_admin_awards")} value={selected.rules.notify_admin_awards===null?"":selected.rules.notify_admin_awards?"1":"0"} onChange={value=>change("notify_admin_awards",value===""?null:value==="1")} disabled={!manage} options={[{value:"",label:t("balancePolicies.undecided")},{value:"1",label:t("balancePolicies.yes")},{value:"0",label:t("balancePolicies.no")}]} />
      {Object.entries(grants).map(([key, value], i) => <div key={key} className="flex items-end gap-2"><TextField id={`bp-grant-${i}`} label={Object.keys(catalog.templates.misrconsult.rules.special_grants as object).includes(key) ? t(`balancePolicies.events.${key}`) : key} type="number" value={String(value)} onChange={v => change("special_grants", { ...grants, [key]: Number(v) })} disabled={!manage} /><Button type="button" variant="ghost" disabled={!manage || busy} onClick={() => change("special_grants", Object.fromEntries(Object.entries(grants).filter(([k]) => k !== key)))}>{t("balancePolicies.remove")}</Button></div>)}
      {manage ? <div className="flex items-end gap-2"><TextField id="bp-event" label={t("balancePolicies.eventName")} value={event} onChange={setEvent} /><Button type="button" disabled={!event.trim()} onClick={() => { change("special_grants", { ...grants, [event.trim()]: 1 }); setEvent(""); }}>{t("balancePolicies.addEvent")}</Button></div> : null}
      {windows.map((window, i) => <div key={i} className="grid gap-2 sm:grid-cols-3"><TextField id={`bp-window-from-${i}`} label={t("balancePolicies.from")} type="date" value={window.from} onChange={value => change("ramadan_windows", windows.map((w, j) => j === i ? { ...w, from: value } : w))} disabled={!manage} /><TextField id={`bp-window-to-${i}`} label={t("balancePolicies.to")} type="date" value={window.to} onChange={value => change("ramadan_windows", windows.map((w, j) => j === i ? { ...w, to: value } : w))} disabled={!manage} /><Button type="button" variant="ghost" disabled={!manage} onClick={() => change("ramadan_windows", windows.filter((_, j) => j !== i))}>{t("balancePolicies.remove")}</Button></div>)}
      {manage ? <Button type="button" variant="ghost" onClick={() => change("ramadan_windows", [...windows, { from: "", to: "" }])}>{t("balancePolicies.addWindow")}</Button> : null}
      {manage ? <Button type="button" onClick={save} disabled={busy} data-testid="bp-save">{t("balancePolicies.save")}</Button> : null}
      {manage ? <div className="grid gap-2"><Button type="button" variant="ghost" disabled={busy || dirty || reason.trim().length < 5} onClick={() => void removePreset()} data-testid="bp-remove">{t("balancePolicies.v7.removePreset")}</Button>
        {removal ? <div role="status" data-testid="bp-remove-preview"><p>{t(removal.action === "archive" ? "balancePolicies.v7.archiveReferenced" : "balancePolicies.v7.deleteUnused")} <bdi>{removal.policy_versions}</bdi></p><Button type="button" disabled={busy || reason.trim().length < 5} onClick={() => void removePreset(true)}>{t("balancePolicies.v7.confirmRemoval")}</Button></div> : null}</div> : null}
      {manage ? <><TextField id="bp-effective" label={t("balancePolicies.effective")} type="date" value={date} onChange={value => { setDate(value); invalidate(); }} />
        <CheckboxField id="bp-retrospective" label={t("balancePolicies.tools.retrospective")} checked={retrospective} onChange={v=>{setRetrospective(v);invalidate();}}/>
        <TextField id="bp-apply-end" label={t("balancePolicies.tools.boundedEnd")} type="date" value={applyEnd} onChange={v=>{setApplyEnd(v);invalidate();}}/>
        {dirty ? <p role="status">{t("balancePolicies.saveFirst")}</p> : null}
        <div className="flex flex-wrap gap-2"><Button type="button" disabled={busy || dirty || !date || reason.trim().length < 5} onClick={() => void inspect("apply", false)} data-testid="bp-preview">{t("balancePolicies.preview")}</Button><Button type="button" variant="ghost" disabled={busy || dirty} onClick={() => void inspect("upgrade", false)}>{t("balancePolicies.upgradePreview")}</Button></div>
        {preview ? <div className="rounded-lg border border-border p-3" data-testid="bp-preview-result">{preview.impact ? <p>{t("balancePolicies.requestsAffected")}: {Object.values(preview.impact).reduce((a, b) => a + b, 0)}</p> : null}{preview.changes ? <p>{t("balancePolicies.changes")}: {Object.keys(preview.changes).length}</p> : null}{preview.preserved_conflicts ? <p>{t("balancePolicies.conflicts")}: {preview.preserved_conflicts.length}</p> : null}<Button type="button" disabled={busy} onClick={() => previewKind && void inspect(previewKind, true)} data-testid="bp-confirm">{t(previewKind === "apply" ? "balancePolicies.apply" : "balancePolicies.upgrade")}</Button></div> : null}</> : null}
    </section> : null}
      <SelectField id="bp-policy-view" label={t("balancePolicies.history")} value={policyView} onChange={v => { setPolicyView(v); setVersionId(""); invalidate(); }} options={["current", "upcoming", "archived"].map(value => ({ value, label: t(`balancePolicies.v7.${value}`) }))} />
    {manage?<section className="grid gap-3 rounded-xl border border-border p-4"><p>{t("balancePolicies.tools.lifecycleNote")}</p>
      <SelectField id="bp-version" label={t("balancePolicies.tools.version")} value={versionId} onChange={v=>{setVersionId(v);invalidate();}} options={[{value:"",label:t("balancePolicies.choose")},...visibleVersions.filter(v=>!v.cancelled_at).map(v=>({value:String(v.id),label:`#${v.id} · ${v.effective_from.slice(0,10)}`}))]}/>
      <TextField id="bp-end" label={t("balancePolicies.tools.endDate")} type="date" value={endDate} onChange={v=>{setEndDate(v);invalidate();}}/>
      <Button disabled={busy||dirty||!selected||!versionId||reason.length<5} onClick={()=>void inspectVersion("correct")}>{t("balancePolicies.tools.correctVersion")}</Button>
      <Button data-testid="bp-end-preview" disabled={busy||!versionId||!endDate||reason.trim().length<5} onClick={()=>void inspectVersion("end")}>{t("balancePolicies.tools.endVersion")}</Button>
      {versionPreview ? <div className="grid gap-2" data-testid="bp-version-preview">
        <p>{t("balancePolicies.requestsAffected")}: {Object.values(versionPreview.impact ?? {}).reduce((a, b) => a + b, 0)}</p>
        {versionPreview.coverage_gap ? <>
          <p role="status">{t("balancePolicies.v7.coverageGap")} <bdi>{endDate}</bdi></p>
          <CheckboxField id="bp-acknowledge-gap" checked={acknowledgeGap} onChange={setAcknowledgeGap} disabled={busy} label={t("balancePolicies.v7.acknowledgeGap")} />
        </> : null}
        {versionPreview.review_required?.length ? <div data-testid="bp-imported-history-impact">
          <p>{t("balancePolicies.v7.policyEndHistory")}</p>
          <ul className="list-disc ps-5">{versionPreview.review_required.map(row => <li key={row.employee_id + ":" + row.year}>
            {t("balancePolicies.account.employee")} <bdi>#{row.employee_id}</bdi> · <bdi>{row.affected_from} → {row.affected_to}</bdi> · <bdi>{row.imported_days}</bdi> {t("balancePolicies.account.days")}
          </li>)}</ul>
        </div> : null}
        {versionPreview.can_activate === false ? <Alert message={t("balancePolicies.v7.correctionBlocked")} /> : null}
        {versionPreview.unchanged ? <p role="status">{t("balancePolicies.v7.policyUnchanged")}</p> : null}
        <Button data-testid="bp-version-confirm" disabled={busy || versionPreview.can_activate === false || !!versionPreview.unchanged || (!!versionPreview.coverage_gap && !acknowledgeGap)} onClick={() => void inspectVersion(versionPreview.action, true)}>{t("balancePolicies.tools.confirmVersion")}</Button>
      </div> : null}
      {createdReviews > 0 ? <p role="status" data-testid="bp-review-items-created">{t("balancePolicies.v7.reviewItemsCreated")} <bdi>{createdReviews}</bdi></p> : null}
    </section>:null}
    <section className="grid gap-2"><h2 className="font-semibold">{t("balancePolicies.history")}</h2>{visibleVersions.map(v => <div key={v.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-border p-3"><span>{v.effective_from.slice(0, 10)} → {v.effective_to?.slice(0, 10) ?? "—"}</span>{v.cancelled_at ? <span>{t("balancePolicies.cancelled")}</span> : manage && v.effective_from.slice(0,10)>((catalog as Catalog & {today?:string}).today??"") ? <Button type="button" variant="ghost" disabled={busy || reason.trim().length < 5} onClick={() => void run(`balance/versions/${v.id}/cancel`, { reason })}>{t("balancePolicies.cancelVersion")}</Button> : null}</div>)}</section>
  </div>;
}
