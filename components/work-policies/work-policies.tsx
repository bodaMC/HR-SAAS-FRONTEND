"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { Modal } from "@/components/ui/modal";
import { CheckboxField, SelectField, TextField } from "@/components/ui/form-controls";
import { useI18n } from "@/lib/i18n/client";
import { DAYS, DAY_KEYS, wpCall, wpErrorKey, type Opt, type Schedule } from "@/lib/work-policies/client";

type Row = Record<string, unknown>;
type Caps = { manage: boolean; assign: boolean; multView: boolean; multManage: boolean };
const TABS = ["schedules", "lateness", "overtime", "midday", "hourly", "holidays", "assignments"] as const;
type Tab = (typeof TABS)[number];
/** The company's own calendar date and database protection state come from the server, never from the browser clock (which is UTC-based here). */
const Ctx = createContext<{ today: string; overlap: boolean }>({ today: "", overlap: true });
const useToday = () => useContext(Ctx).today;
const num = (v: string) => (v.trim() === "" ? "" : Number(v));

function useLoad<T>(path: string, tick: number) {
  const [data, setData] = useState<T[] | null>(null);
  const [failed, setFailed] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    wpCall("GET", path).then((r) => { if (!live) return; if (r.ok) { setData(((r.data as { data?: T[] }).data) ?? []); setFailed(null); } else setFailed(r.status); });
    return () => { live = false; };
  }, [path, tick]);
  return { data, failed };
}

export function WorkPolicies({ caps }: { caps: Caps }) {
  const { t } = useI18n();
  const [tab, setTab] = useState<Tab>("schedules");
  const [ctx, setCtx] = useState<{ today: string; overlap: boolean } | null>(null);
  const [ctxFailed, setCtxFailed] = useState(false);
  useEffect(() => {
    let live = true;
    wpCall("GET", "context").then((r) => {
      if (!live) return;
      const d = (r.data as { data?: { today?: string; db_overlap_protection?: boolean } } | undefined)?.data;
      if (r.ok && d?.today) setCtx({ today: d.today, overlap: d.db_overlap_protection !== false }); else setCtxFailed(true);
    });
    return () => { live = false; };
  }, []);
  if (ctxFailed) return <Alert message={t("workPolicies.err.generic")} />;
  if (!ctx) return <p className="text-sm text-foreground-muted">{t("workPolicies.loading")}</p>;
  return (
    <Ctx.Provider value={ctx}>
    <div className="grid gap-4" data-testid="work-policies">
      {!ctx.overlap && <div data-testid="wp-overlap-warning"><Alert message={t("workPolicies.overlapWarning")} /></div>}
      <div role="tablist" className="flex flex-wrap gap-1 border-b border-border">
        {TABS.map((k) => (
          <button key={k} role="tab" aria-selected={tab === k} data-testid={`wp-tab-${k}`} onClick={() => setTab(k)}
            className={`px-3 py-2 text-sm ${tab === k ? "border-b-2 border-brand-accent font-semibold text-foreground" : "text-foreground-muted"}`}>{t(`workPolicies.tabs.${k}`)}</button>
        ))}
      </div>
      {tab === "schedules" && <Schedules canManage={caps.manage} />}
      {(tab === "lateness" || tab === "overtime" || tab === "midday" || tab === "hourly") && <PolicyVersions key={tab} type={tab} caps={caps} />}
      {tab === "holidays" && <Holidays canManage={caps.manage} />}
      {tab === "assignments" && <Assignments canAssign={caps.assign} />}
    </div>
    </Ctx.Provider>
  );
}

function ErrBox({ k }: { k: string | null }) { const { t } = useI18n(); return k ? <Alert message={t(k)} /> : null; }
function Dates({ from, to, setFrom, setTo, fromDisabled }: { from: string; to: string; setFrom: (v: string) => void; setTo: (v: string) => void; fromDisabled?: boolean }) {
  const { t } = useI18n();
  return (<div className="grid gap-3 sm:grid-cols-2"><TextField id="wp-from" label={t("workPolicies.from")} type="date" value={from} onChange={setFrom} disabled={fromDisabled} /><TextField id="wp-to" label={t("workPolicies.to")} type="date" value={to} onChange={setTo} /></div>);
}
function Footer({ pending, onSave, saveLabel }: { pending: boolean; onSave: () => void; saveLabel?: string }) {
  const { t } = useI18n();
  return (<div className="flex justify-end gap-2"><Button variant="ghost" data-modal-cancel type="button">{t("workPolicies.cancel")}</Button><Button data-testid="wp-save" onClick={onSave} disabled={pending} aria-busy={pending}>{saveLabel ?? t("workPolicies.save")}</Button></div>);
}

function CancelEntry({ detail, testId, onConfirm }: { detail: string; testId: string; onConfirm: () => Promise<boolean> }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const busy = useRef(false);
  const confirm = async () => {
    if (busy.current) return;
    busy.current = true; setPending(true);
    try { if (await onConfirm()) setOpen(false); else setFailed(true); } catch { setFailed(true); } finally { busy.current = false; setPending(false); }
  };
  return <><Button variant="ghost" className="ms-2 h-8 px-2" data-testid={testId} onClick={() => { setFailed(false); setOpen(true); }}>{t("workPolicies.cancelEntry")}</Button>
    <Modal open={open} title={t("workPolicies.cancelEntry")} onClose={() => setOpen(false)} pending={pending} footer={<Footer pending={pending} onSave={confirm} saveLabel={t("workPolicies.cancelEntry")} />}>
      {failed && <Alert message={t("workPolicies.err.generic")} />}<p>{t("workPolicies.confirmCancelEntry")}</p><p className="mt-2 text-sm">{detail}</p>
    </Modal></>;
}

function useEmployeeSettings(emp: string, tick: number, field: "payment_basis" | "overtime_multiplier") {
  const [result, setResult] = useState<{ key: string; rows: Row[] | null; failed: boolean } | null>(null);
  const key = `${emp}:${tick}:${field}`;
  useEffect(() => {
    let live = true;
    if (emp) wpCall("GET", `employees/${emp}/settings`).then((r) => {
      if (live) setResult({ key, rows: r.ok ? (((r.data as { data?: Record<string, Row[]> }).data?.[field]) ?? []) : null, failed: !r.ok });
    }).catch(() => { if (live) setResult({ key, rows: null, failed: true }); });
    return () => { live = false; };
  }, [emp, key, field]);
  return result?.key === key ? result : { key, rows: null, failed: false };
}

/* ---------------- Schedules ---------------- */
function Schedules({ canManage }: { canManage: boolean }) {
  const today = useToday();
  const { t, locale } = useI18n();
  const [tick, setTick] = useState(0);
  const [view, setView] = useState("active");
  const { data, failed } = useLoad<Schedule>("schedules", tick);
  const [edit, setEdit] = useState<{ s: Partial<Schedule>; id: number | null } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [f, setF] = useState<Record<string, string>>({});
  const [days, setDays] = useState<number[]>([]);
  const [flags, setFlags] = useState({ is_default: false });
  const open = (s: Partial<Schedule>, id: number | null) => {
    setErr(null); setEdit({ s, id });
    setF({ name: s.name ?? "", name_ar: s.name_ar ?? "", kind: s.kind ?? "standard", daily_minutes: String(s.daily_minutes ?? 480), start_time: s.start_time ?? "09:00", attendance_type: s.attendance_type ?? "fixed", earliest_start_time: s.earliest_start_time ?? "", break_minutes: String(s.break_minutes ?? 0), effective_from: s.effective_from ?? today, effective_to: s.effective_to ?? "" });
    setDays(s.working_days ?? [0, 1, 2, 3, 4]); setFlags({ is_default: s.is_default ?? false });
  };
  const set = (k: string) => (v: string) => setF((o) => ({ ...o, [k]: v }));
  const save = async () => {
    setPending(true);
    const locked = edit?.id !== null && edit?.s.locked;
    const body: Row = locked ? { name: f.name, name_ar: f.name_ar, effective_from: edit?.s.effective_from, effective_to: f.effective_to || null }
      : { name: f.name, name_ar: f.name_ar, kind: f.kind, is_default: f.kind === "standard" && flags.is_default, working_days: days, daily_minutes: num(f.daily_minutes), start_time: f.start_time, attendance_type: f.attendance_type, earliest_start_time: f.attendance_type === "flexible" ? f.earliest_start_time : null, break_minutes: num(f.break_minutes), effective_from: f.effective_from, effective_to: f.effective_to || null };
    const r = edit?.id ? await wpCall("PUT", `schedules/${edit.id}`, body) : await wpCall("POST", "schedules", body);
    setPending(false);
    if (!r.ok) { setErr(wpErrorKey(r)); return; }
    setEdit(null); setTick((x) => x + 1);
  };
  const cancelSchedule = async (id: number) => { const r = await wpCall("PUT", `schedules/${id}`, { is_active: false }); if (!r.ok) { setErr(wpErrorKey(r)); return; } setErr(null); setTick((x) => x + 1); };
  const lockedEdit = !!edit && edit.id !== null && !!edit.s.locked;
  if (failed) return <Alert message={t(failed === 403 ? "workPolicies.err.forbidden" : "workPolicies.err.generic")} />;
  return (
    <section className="grid gap-3" data-testid="wp-schedules">
      <div className="flex items-center justify-between"><h2 className="text-sm font-semibold">{t("workPolicies.tabs.schedules")}</h2>{canManage && <Button data-testid="wp-schedule-new" onClick={() => open({}, null)}>{t("workPolicies.add")}</Button>}</div>
      <ErrBox k={edit ? null : err} />
      <SelectField id="wp-schedule-view" label={t("workPolicies.tabs.schedules")} value={view} onChange={setView} options={[{ value: "active", label: t("balancePolicies.v7.current") }, { value: "upcoming", label: t("balancePolicies.v7.upcoming") }, { value: "archived", label: t("balancePolicies.v7.archived") }]} />
      {data === null ? <p className="text-sm text-foreground-muted">{t("workPolicies.loading")}</p> : data.length === 0 ? <p className="text-sm text-foreground-muted">{t("workPolicies.noSchedules")}</p> : (
        <ul className="grid gap-2">{data.filter(s => view === "archived" ? s.status === "expired" || s.status === "cancelled" : s.status === view).map((s) => (
          <li key={s.id} className="rounded-lg border border-border p-3 text-sm" data-testid="wp-schedule-row">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium">{locale === "ar" && s.name_ar ? s.name_ar : s.name} <span className="text-xs text-foreground-muted">{t(`workPolicies.kind.${s.kind}`)}{s.is_default ? ` · ${t("workPolicies.default")}` : ""}{` · ${t(`workPolicies.status.${s.status}`)}`}{s.locked ? ` · ${t("workPolicies.locked")}` : ""}</span></span>
              {canManage && <span className="flex gap-1">{(s.status === "upcoming" || s.status === "active") && <Button variant="ghost" className="h-9 px-3" onClick={() => open(s, s.id)}>{t("workPolicies.edit")}</Button>}{s.status === "upcoming" && !s.locked && <Button variant="ghost" className="h-9 px-3" data-testid={`wp-schedule-cancel-${s.id}`} onClick={() => cancelSchedule(s.id)}>{t("workPolicies.cancelSchedule")}</Button>}<Button variant="ghost" className="h-9 px-3" data-testid={`wp-schedule-dup-${s.id}`} onClick={() => open({ ...s, name: `${s.name} (2)`, locked: false, is_default: false, effective_from: today, effective_to: s.kind === "temporary" ? null : s.effective_to }, null)}>{t("workPolicies.duplicate")}</Button></span>}
            </div>
            <p className="mt-1 text-foreground-muted" dir="ltr">{s.working_days.map((d) => t(`workPolicies.days.${DAY_KEYS[d]}`)).join(" ")} · {s.start_time}-{s.official_end_time} ({s.daily_minutes} {t("workPolicies.min")}){s.attendance_type === "flexible" ? ` · ${t("workPolicies.flexible")} ${s.earliest_start_time}-${s.earliest_departure_time}` : ""}{s.break_minutes ? ` · ${t("workPolicies.break")} ${s.break_minutes}` : ""}</p>
            <p className="text-xs text-foreground-muted" dir="ltr">{s.effective_from} → {s.effective_to ?? t("workPolicies.open")}</p>
          </li>))}</ul>)}
      <Modal open={edit !== null} title={edit?.id ? t("workPolicies.editSchedule") : t("workPolicies.newSchedule")} onClose={() => setEdit(null)} pending={pending} footer={<Footer pending={pending} onSave={save} />}>
        <div className="grid gap-3">
          <ErrBox k={err} />
          {lockedEdit && <p className="text-xs text-foreground-muted" data-testid="wp-locked-note">{t("workPolicies.err.schedule_locked")}</p>}
          <TextField id="wp-name" label={t("workPolicies.name")} value={f.name ?? ""} onChange={set("name")} maxLength={255} />
          <TextField id="wp-name-ar" label={t("workPolicies.nameAr")} value={f.name_ar ?? ""} onChange={set("name_ar")} maxLength={255} dir="rtl" />
          <SelectField id="wp-kind" label={t("workPolicies.type")} value={f.kind ?? "standard"} onChange={set("kind")} disabled={edit?.id !== null || lockedEdit} options={[{ value: "standard", label: t("workPolicies.kind.standard") }, { value: "temporary", label: t("workPolicies.kind.temporary") }]} />
          {f.kind === "temporary" && <p className="text-xs text-foreground-muted" data-testid="wp-seasonal-note">{t("workPolicies.seasonalNote")}</p>}
          {f.kind === "standard" && <CheckboxField id="wp-default" label={t("workPolicies.defaultSchedule")} checked={flags.is_default} disabled={lockedEdit} onChange={(v) => setFlags((o) => ({ ...o, is_default: v }))} />}
          <fieldset className="flex flex-wrap gap-3" disabled={lockedEdit}><legend className="text-sm font-medium">{t("workPolicies.workingDays")}</legend>
            {DAYS.map((d) => <CheckboxField key={d} id={`wp-day-${d}`} label={t(`workPolicies.days.${DAY_KEYS[d]}`)} checked={days.includes(d)} disabled={lockedEdit} onChange={(v) => setDays((o) => (v ? [...o, d] : o.filter((x) => x !== d)))} />)}</fieldset>
          <div className="grid gap-3 sm:grid-cols-3">
            <TextField id="wp-start" label={t("workPolicies.startTime")} type="time" value={f.start_time ?? ""} onChange={set("start_time")} disabled={lockedEdit} />
            <TextField id="wp-dur" label={t("workPolicies.dailyMinutes")} type="number" value={f.daily_minutes ?? ""} onChange={set("daily_minutes")} disabled={lockedEdit} />
            <TextField id="wp-break" label={t("workPolicies.breakMinutes")} type="number" value={f.break_minutes ?? ""} onChange={set("break_minutes")} disabled={lockedEdit} />
            <p className="text-xs text-foreground-muted sm:col-span-2" data-testid="wp-break-note">{t("workPolicies.breakNote")}</p>
          </div>
          <SelectField id="wp-att" label={t("workPolicies.attendanceType")} value={f.attendance_type ?? "fixed"} onChange={set("attendance_type")} disabled={lockedEdit} options={[{ value: "fixed", label: t("workPolicies.fixed") }, { value: "flexible", label: t("workPolicies.flexible") }]} />
          {f.attendance_type === "flexible" && <TextField id="wp-earliest" label={t("workPolicies.earliestStart")} type="time" value={f.earliest_start_time ?? ""} onChange={set("earliest_start_time")} disabled={lockedEdit} />}
          <Dates from={f.effective_from ?? ""} to={f.effective_to ?? ""} setFrom={set("effective_from")} setTo={set("effective_to")} fromDisabled={lockedEdit} />
        </div>
      </Modal>
    </section>
  );
}

/* ---------------- Versioned policies (lateness, overtime, mid-day, hourly) ---------------- */
type FieldSpec = { k: string; kind: "int" | "time" | "bool" | "sel"; opts?: string[]; def: string | boolean };
const ROUND = ["nearest", "up", "down"];
const SPECS: Record<string, FieldSpec[]> = {
  lateness: [
    { k: "allowance_minutes", kind: "int", def: "0" }, { k: "multiplier_applies_to", kind: "sel", opts: ["entire", "excess"], def: "entire" },
    { k: "include_morning_lateness", kind: "bool", def: true }, { k: "include_early_departure", kind: "bool", def: true }, { k: "late_stay_compensates", kind: "bool", def: false },
  ],
  overtime: [
    { k: "min_minutes", kind: "int", def: "0" }, { k: "rounding_interval_minutes", kind: "int", def: "15" }, { k: "rounding_method", kind: "sel", opts: ROUND, def: "nearest" },
    { k: "requires_authorization", kind: "bool", def: true }, { k: "allow_manual_reduction", kind: "bool", def: true },
    { k: "dayoff_earliest_start", kind: "time", def: "" }, { k: "holiday_earliest_start", kind: "time", def: "" },
    { k: "comp_min_minutes", kind: "int", def: "0" }, { k: "comp_rounding_interval_minutes", kind: "int", def: "15" }, { k: "comp_rounding_method", kind: "sel", opts: ROUND, def: "nearest" },
  ],
  midday: [{ k: "settlement_order", kind: "sel", opts: ["c,o,p", "o,c,p", "c,p", "o,p", "p"], def: "c,o,p" }, { k: "rejected_counts_in_lateness", kind: "bool", def: false }],
  hourly: [{ k: "rounding_interval_minutes", kind: "int", def: "15" }, { k: "rounding_method", kind: "sel", opts: ROUND, def: "nearest" }],
};
type Tier = { from_minutes: string; to_minutes: string; multiplier: string };

function PolicyVersions({ type, caps }: { type: Tab; caps: Caps }) {
  const today = useToday();
  const { t } = useI18n();
  const spec = SPECS[type];
  const [tick, setTick] = useState(0);
  const [view, setView] = useState("current");
  const { data, failed } = useLoad<Row>(`policies/${type}`, tick);
  const visibleRows = (data ?? []).filter(row => {
    const expired = !!row.cancelled_at || (!!row.effective_to && String(row.effective_to).slice(0, 10) < today);
    return view === "archived" ? expired : !expired && (view === "upcoming" ? String(row.effective_from).slice(0, 10) > today : String(row.effective_from).slice(0, 10) <= today);
  });
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [v, setV] = useState<Record<string, string | boolean>>({});
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState("");
  const [reason, setReason] = useState("");
  const [tiers, setTiers] = useState<Tier[]>([]);
  const show = (k: string, x: unknown) => (typeof x === "boolean" ? t(x ? "workPolicies.yes" : "workPolicies.no") : x === null || x === "" || x === undefined ? "-" : k === "settlement_order" || k === "rounding_method" || k === "comp_rounding_method" || k === "multiplier_applies_to" ? t(`workPolicies.opt.${String(x).replace(/,/g, "")}`) : String(x));
  const [action, setAction] = useState<"new" | "correct" | "cancel" | "end">("new");
  const [target, setTarget] = useState<Row>();
  const submitting = useRef(false);
  const start = (base?: Row, op: typeof action = "new") => {
    setAction(op); setTarget(base);
    setErr(null); setReason(""); setFrom(today); setTo("");
    setV(Object.fromEntries(spec.map((s) => [s.k, base && base[s.k] !== undefined && base[s.k] !== null ? (s.kind === "int" ? String(base[s.k]) : (base[s.k] as string | boolean)) : s.def])));
    setTiers(((base?.tiers as { from_minutes: number; to_minutes: number | null; multiplier: string }[]) ?? []).map((x) => ({ from_minutes: String(x.from_minutes), to_minutes: x.to_minutes === null ? "" : String(x.to_minutes), multiplier: x.multiplier })));
    if (base && op !== "new") { setFrom(String(base.effective_from)); setTo(op === "end" ? today : String(base.effective_to ?? "")); }
    setOpen(true);
  };
  const save = async () => {
    if (submitting.current) return;
    if (action !== "new" && !reason.trim()) { setErr("workPolicies.err.required"); return; }
    submitting.current = true; setPending(true);
    const body: Row = { effective_from: from, effective_to: to || null, ...(reason.trim() ? { reason } : {}) };
    for (const s of spec) body[s.k] = s.kind === "int" ? num(String(v[s.k])) : s.kind === "time" ? (v[s.k] || null) : v[s.k];
    if (type === "lateness") body.tiers = tiers.map((x) => ({ from_minutes: num(x.from_minutes), to_minutes: x.to_minutes === "" ? null : num(x.to_minutes), multiplier: x.multiplier }));
    const r = await wpCall("POST", `policies/${type}${action === "new" ? "" : `/${target?.id}/${action}`}`, body);
    submitting.current = false; setPending(false);
    if (!r.ok) { setErr(wpErrorKey(r)); return; }
    setOpen(false); setTick((x) => x + 1);
  };
  /* Suggest the next tier row so ranges stay contiguous. */
  const addTier = () => setTiers((o) => { const last = o[o.length - 1]; const next = last ? (last.to_minutes === "" ? "" : String(Number(last.to_minutes) + 1)) : String(Number(v.allowance_minutes || 0) + 1); return [...o.map((x, i) => (i === o.length - 1 && x.to_minutes === "" ? { ...x, to_minutes: String(Number(x.from_minutes) + 29) } : x)), { from_minutes: last && last.to_minutes === "" ? String(Number(last.from_minutes) + 30) : next, to_minutes: "", multiplier: "1" }]; });
  if (failed) return <Alert message={t(failed === 403 ? "workPolicies.err.forbidden" : "workPolicies.err.generic")} />;
  return (
    <section className="grid gap-3" data-testid={`wp-${type}`}>
      <div className="flex items-center justify-between"><h2 className="text-sm font-semibold">{t(`workPolicies.tabs.${type}`)}</h2>{caps.manage && <Button data-testid={`wp-${type}-new`} onClick={() => start(data?.find((r) => !r.cancelled_at))}>{t("workPolicies.newVersion")}</Button>}</div>
      <p className="text-xs text-foreground-muted">{t(`workPolicies.help.${type}`)}</p>
      <SelectField id={`wp-${type}-view`} label={t(`workPolicies.tabs.${type}`)} value={view} onChange={setView} options={["current", "upcoming", "archived"].map(value => ({ value, label: t(`balancePolicies.v7.${value}`) }))} />
      {data === null ? <p className="text-sm text-foreground-muted">{t("workPolicies.loading")}</p> : data.length === 0 ? <p className="text-sm text-foreground-muted">{t("workPolicies.noPolicy")}</p> : (
        <ul className="grid gap-2">{visibleRows.map((row) => (
          <li key={String(row.id)} className="rounded-lg border border-border p-3 text-sm" data-testid={`wp-${type}-row`}>
            <p className="font-medium" dir="ltr">{String(row.effective_from)} → {row.effective_to ? String(row.effective_to) : t("workPolicies.open")}</p>
            {row.cancelled_at ? <p>{t("workPolicies.status.cancelled")}</p> : caps.manage && <div className="flex flex-wrap gap-2">{(["correct", "cancel", "end"] as const).filter(op => op !== "end" || (String(row.effective_from) <= today && (!row.effective_to || String(row.effective_to) > today))).map(op => <Button key={op} variant="ghost" onClick={() => start(row, op)}>{t(`workPolicies.lifecycle.${op}`)}</Button>)}</div>}
            <dl className="mt-1 grid gap-x-4 gap-y-1 sm:grid-cols-2">{spec.map((s) => (<div key={s.k} className="flex justify-between gap-2"><dt className="text-foreground-muted">{t(`workPolicies.f.${s.k}`)}</dt><dd dir="ltr">{show(s.k, row[s.k])}</dd></div>))}</dl>
            {type === "lateness" && Array.isArray(row.tiers) && (row.tiers as { from_minutes: number; to_minutes: number | null; multiplier: string }[]).length > 0 && (
              <ul className="mt-2 text-xs text-foreground-muted" dir="ltr">{(row.tiers as { from_minutes: number; to_minutes: number | null; multiplier: string }[]).map((x) => <li key={x.from_minutes}>{x.from_minutes}-{x.to_minutes ?? "∞"} {t("workPolicies.min")} × {x.multiplier}</li>)}</ul>)}
          </li>))}</ul>)}
      {type === "overtime" && caps.multView && <Multiplier canManage={caps.multManage} />}
      {type === "hourly" && <PaymentBasis canAssign={caps.assign} />}
      <Modal open={open} title={action === "new" ? t("workPolicies.newVersion") : t(`workPolicies.lifecycle.${action}`)} onClose={() => setOpen(false)} pending={pending} footer={<Footer pending={pending} onSave={save} />}>
        <div className="grid gap-3">
          <ErrBox k={err} />
          <p className="text-xs text-foreground-muted">{t(action === "new" ? "workPolicies.versionNote" : "workPolicies.lifecycle.confirm")}</p>
          {action === "new" ? <Dates from={from} to={to} setFrom={setFrom} setTo={setTo} /> : <p>{String(target?.effective_from)} → {String(target?.effective_to ?? t("workPolicies.open"))}</p>}
          {action === "end" && <TextField id="wp-policy-end" type="date" label={t("workPolicies.to")} value={to} onChange={setTo} />}
          {(action === "new" || action === "correct") && spec.map((s) => s.kind === "bool"
            ? <CheckboxField key={s.k} id={`wp-f-${s.k}`} label={t(`workPolicies.f.${s.k}`)} checked={v[s.k] === true} onChange={(x) => setV((o) => ({ ...o, [s.k]: x }))} />
            : s.kind === "sel"
              ? <SelectField key={s.k} id={`wp-f-${s.k}`} label={t(`workPolicies.f.${s.k}`)} value={String(v[s.k])} onChange={(x) => setV((o) => ({ ...o, [s.k]: x }))} options={(s.opts ?? []).map((o) => ({ value: o, label: t(`workPolicies.opt.${o.replace(/,/g, "")}`) }))} />
              : <TextField key={s.k} id={`wp-f-${s.k}`} label={t(`workPolicies.f.${s.k}`)} type={s.kind === "time" ? "time" : "number"} value={String(v[s.k] ?? "")} onChange={(x) => setV((o) => ({ ...o, [s.k]: x }))} />)}
          {type === "lateness" && (action === "new" || action === "correct") && (
            <fieldset className="grid gap-2"><legend className="text-sm font-medium">{t("workPolicies.tiers")}</legend>
              {tiers.map((x, i) => (
                <div key={i} className="grid grid-cols-[1fr_1fr_1fr_auto] items-end gap-2" data-testid="wp-tier">
                  <TextField id={`wp-tier-from-${i}`} label={t("workPolicies.tierFrom")} type="number" value={x.from_minutes} onChange={(s) => setTiers((o) => o.map((y, j) => (j === i ? { ...y, from_minutes: s } : y)))} />
                  <TextField id={`wp-tier-to-${i}`} label={t("workPolicies.tierTo")} type="number" value={x.to_minutes} onChange={(s) => setTiers((o) => o.map((y, j) => (j === i ? { ...y, to_minutes: s } : y)))} />
                  <TextField id={`wp-tier-mult-${i}`} label={t("workPolicies.multiplier")} value={x.multiplier} onChange={(s) => setTiers((o) => o.map((y, j) => (j === i ? { ...y, multiplier: s } : y)))} />
                  <Button variant="ghost" type="button" className="h-9 px-3" onClick={() => setTiers((o) => o.filter((_, j) => j !== i))}>{t("workPolicies.remove")}</Button>
                </div>))}
              <div><Button variant="ghost" type="button" data-testid="wp-tier-add" onClick={addTier}>{t("workPolicies.addTier")}</Button></div>
            </fieldset>)}
          <TextField id="wp-reason" label={t("workPolicies.reason")} value={reason} onChange={setReason} maxLength={500} />
        </div>
      </Modal>
    </section>
  );
}

/* ---------------- Employee pickers and per-employee settings ---------------- */
function useEmployees() {
  const [q, setQ] = useState("");
  const [opts, setOpts] = useState<Opt[]>([]);
  useEffect(() => { let live = true; const h = setTimeout(() => { wpCall("GET", `employees?q=${encodeURIComponent(q)}`).then((r) => { if (live && r.ok) setOpts(((r.data as { data?: Opt[] }).data) ?? []); }); }, 200); return () => { live = false; clearTimeout(h); }; }, [q]);
  return { q, setQ, opts };
}

function EmployeeSelect({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  const { t } = useI18n();
  const { q, setQ, opts } = useEmployees();
  return (<div className="grid gap-2 sm:grid-cols-2"><TextField id={`${id}-q`} label={t("workPolicies.searchEmployee")} value={q} onChange={setQ} maxLength={60} />
    <SelectField id={id} label={t("workPolicies.employee")} value={value} onChange={onChange} options={[{ value: "", label: "-" }, ...opts.map((o) => ({ value: String(o.id), label: `${o.name} (${o.number})` }))]} /></div>);
}

function Multiplier({ canManage }: { canManage: boolean }) {
  const today = useToday();
  const { t } = useI18n();
  const [emp, setEmp] = useState("");
  const [mult, setMult] = useState("1");
  const [from, setFrom] = useState(today);
  const [err, setErr] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const { rows, failed } = useEmployeeSettings(emp, tick, "overtime_multiplier");
  const save = async () => { const r = await wpCall("POST", `employees/${emp}/overtime-multiplier`, { multiplier: mult, effective_from: from }); if (!r.ok) { setErr(wpErrorKey(r)); return; } setErr(null); setTick((x) => x + 1); };
  const cancel = async (id: unknown) => { const r = await wpCall("POST", `employees/${emp}/overtime-multiplier/${String(id)}/cancel`, {}); if (!r.ok) { setErr(wpErrorKey(r)); return false; } setErr(null); setTick((x) => x + 1); return true; };
  return (
    <section className="grid gap-3 rounded-lg border border-border p-3" data-testid="wp-multiplier">
      <h3 className="text-sm font-semibold">{t("workPolicies.employeeMultiplier")}</h3>
      <p className="text-xs text-foreground-muted">{t("workPolicies.multiplierNote")}</p>
      <EmployeeSelect id="wp-mult-emp" value={emp} onChange={(v) => { setEmp(v); setErr(null); setTick((x) => x + 1); }} />
      {emp && (<>
        {failed ? <Alert message={t("workPolicies.err.generic")} /> : rows === null ? <p>{t("workPolicies.loading")}</p> : <ul className="text-sm" dir="ltr">{rows.length === 0 ? <li className="text-foreground-muted">1.000 ({t("workPolicies.default")})</li> : rows.map((r) => <li key={String(r.id)} data-testid="wp-mult-row">{String(r.multiplier)} · {String(r.effective_from)} → {r.effective_to ? String(r.effective_to) : t("workPolicies.open")}{canManage && String(r.effective_from) >= today && <CancelEntry testId="wp-mult-cancel" detail={`${String(r.multiplier)} · ${String(r.effective_from)}`} onConfirm={() => cancel(r.id)} />}</li>)}</ul>}
        {canManage && (<div className="flex flex-wrap items-end gap-2"><ErrBox k={err} /><div className="w-28"><TextField id="wp-mult" label={t("workPolicies.multiplier")} value={mult} onChange={setMult} /></div><div className="w-44"><TextField id="wp-mult-from" label={t("workPolicies.from")} type="date" value={from} onChange={setFrom} /></div><Button data-testid="wp-mult-save" onClick={save}>{t("workPolicies.save")}</Button></div>)}
      </>)}
    </section>
  );
}

function PaymentBasis({ canAssign }: { canAssign: boolean }) {
  const today = useToday();
  const { t } = useI18n();
  const [emp, setEmp] = useState("");
  const [basis, setBasis] = useState("hourly");
  const [start, setStart] = useState("");
  const [from, setFrom] = useState(today);
  const [err, setErr] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const { rows, failed } = useEmployeeSettings(emp, tick, "payment_basis");
  const save = async () => { const r = await wpCall("POST", `employees/${emp}/payment-basis`, { payment_basis: basis, hourly_eligible_start: basis === "hourly" && start ? start : null, effective_from: from }); if (!r.ok) { setErr(wpErrorKey(r)); return; } setErr(null); setTick((x) => x + 1); };
  const cancel = async (id: unknown) => { const r = await wpCall("POST", `employees/${emp}/payment-basis/${String(id)}/cancel`, {}); if (!r.ok) { setErr(wpErrorKey(r)); return false; } setErr(null); setTick((x) => x + 1); return true; };
  return (
    <section className="grid gap-3 rounded-lg border border-border p-3" data-testid="wp-payment-basis">
      <h3 className="text-sm font-semibold">{t("workPolicies.paymentBasis")}</h3>
      <EmployeeSelect id="wp-pb-emp" value={emp} onChange={(v) => { setEmp(v); setErr(null); setTick((x) => x + 1); }} />
      {emp && (<>
        {failed ? <Alert message={t("workPolicies.err.generic")} /> : rows === null ? <p>{t("workPolicies.loading")}</p> : <ul className="text-sm" dir="ltr">{rows.length === 0 ? <li className="text-foreground-muted">{t("workPolicies.basis.monthly")} ({t("workPolicies.default")})</li> : rows.map((r) => <li key={String(r.id)} data-testid="wp-pb-row">{t(`workPolicies.basis.${String(r.payment_basis)}`)}{r.hourly_eligible_start ? ` ${String(r.hourly_eligible_start)}` : ""} · {String(r.effective_from)} → {r.effective_to ? String(r.effective_to) : t("workPolicies.open")}{canAssign && String(r.effective_from) >= today && <CancelEntry testId="wp-pb-cancel" detail={`${t(`workPolicies.basis.${String(r.payment_basis)}`)} · ${String(r.effective_from)}`} onConfirm={() => cancel(r.id)} />}</li>)}</ul>}
        {canAssign && (<div className="grid gap-2 sm:grid-cols-3"><ErrBox k={err} />
          <SelectField id="wp-pb" label={t("workPolicies.paymentBasis")} value={basis} onChange={setBasis} options={[{ value: "monthly", label: t("workPolicies.basis.monthly") }, { value: "hourly", label: t("workPolicies.basis.hourly") }]} />
          {basis === "hourly" && <TextField id="wp-pb-start" label={t("workPolicies.hourlyStart")} type="time" value={start} onChange={setStart} />}
          <TextField id="wp-pb-from" label={t("workPolicies.from")} type="date" value={from} onChange={setFrom} />
          <div><Button data-testid="wp-pb-save" onClick={save}>{t("workPolicies.save")}</Button></div></div>)}
      </>)}
    </section>
  );
}

/** D08: readiness of the Ramadan calendar for the current and next year (policy mode, per-year status, recorded windows). */
function RamadanReadiness({ tick = 0 }: { tick?: number }) {
  const { t } = useI18n();
  const [failed, setFailed] = useState(false);
  const [data, setData] = useState<{ policy: boolean; mode?: string; years?: Record<string, string>; windows?: { from: string; to: string; status: string }[] } | null>(null);
  useEffect(() => { let live = true; wpCall("GET", "ramadan-readiness").then((r) => { if (!live) return; setFailed(!r.ok); if (r.ok) setData(r.data as { policy: boolean }); }).catch(() => { if (live) setFailed(true); }); return () => { live = false; }; }, [tick]);
  if (failed) return <Alert message={t("workPolicies.err.generic")} />;
  if (!data || !data.policy) return null;
  const statusLabel = (v: string) => { const k = `workPolicies.readiness.${v}`; const r = t(k); return r === k ? v : r; };
  return (
    <section className="grid gap-2 rounded-xl border border-border bg-surface p-4" data-testid="wp-ramadan-readiness">
      <h2 className="text-sm font-semibold">{t("workPolicies.readiness.title")}</h2>
      <p className="text-sm">{t("workPolicies.readiness.mode")}: <span className="font-medium">{statusLabel(data.mode ?? "disabled")}</span></p>
      <div className="flex flex-wrap gap-2">{Object.entries(data.years ?? {}).map(([year, status]) => <span key={year} className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${status === "confirmed" ? "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300" : status === "tentative" ? "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300" : "bg-surface-muted text-foreground-muted"}`}><span dir="ltr">{year}</span> · {statusLabel(status)}</span>)}</div>
      {(data.windows ?? []).length ? <ul className="grid gap-1 text-xs text-foreground-muted">{(data.windows ?? []).map((w) => <li key={`${w.from}-${w.to}`}><span dir="ltr">{w.from} → {w.to}</span> · {statusLabel(w.status)}</li>)}</ul> : <p className="text-xs text-foreground-muted">{t("workPolicies.readiness.noWindows")}</p>}
    </section>
  );
}

/* ---------------- Holidays ---------------- */
interface Holiday { id: number; name: string; name_ar: string | null; start_date: string; end_date: string; is_active: boolean; kind: string; confirmation_status: string | null }
function Holidays({ canManage }: { canManage: boolean }) {
  const today = useToday();
  const { t, locale } = useI18n();
  const [tick, setTick] = useState(0);
  const { data, failed } = useLoad<Holiday>("holidays", tick);
  const [edit, setEdit] = useState<{ id: number | null } | null>(null);
  const [f, setF] = useState({ name: "", name_ar: "", start_date: today, end_date: "", is_active: true, kind: "holiday", confirmation_status: "tentative" });
  const [err, setErr] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [impact, setImpact] = useState<{ pending_permission_requests: number; approved_permission_requests: number; months_with_shared_quota: string[] } | null>(null);
  const open = (h?: Holiday) => { setErr(null); setImpact(null); setF(h ? { name: h.name, name_ar: h.name_ar ?? "", start_date: h.start_date, end_date: h.end_date, is_active: h.is_active, kind: h.kind ?? "holiday", confirmation_status: h.confirmation_status ?? "tentative" } : { name: "", name_ar: "", start_date: today, end_date: "", is_active: true, kind: "holiday", confirmation_status: "tentative" }); setEdit({ id: h?.id ?? null }); };
  const save = async () => {
    setPending(true);
    const body = { name: f.name, name_ar: f.name_ar, start_date: f.start_date, end_date: f.end_date || f.start_date, is_active: f.is_active };
    const r = edit?.id ? await wpCall("PUT", `holidays/${edit.id}`, { ...body, confirmation_status: f.kind === "ramadan" ? f.confirmation_status : undefined }) : await wpCall("POST", "holidays", { ...body, kind: f.kind, confirmation_status: f.kind === "ramadan" ? f.confirmation_status : undefined });
    setPending(false);
    if (!r.ok) { setErr(wpErrorKey(r)); return; }
    setEdit(null); setTick((x) => x + 1);
  };
  const toggle = async (h: Holiday) => { const r = await wpCall("PUT", `holidays/${h.id}`, { is_active: !h.is_active }); if (r.ok) setTick((x) => x + 1); };
  if (failed) return <Alert message={t(failed === 403 ? "workPolicies.err.forbidden" : "workPolicies.err.generic")} />;
  return (
    <section className="grid gap-3" data-testid="wp-holidays">
      <div className="flex items-center justify-between"><h2 className="text-sm font-semibold">{t("workPolicies.tabs.holidays")}</h2>{canManage && <Button data-testid="wp-holiday-new" onClick={() => open()}>{t("workPolicies.add")}</Button>}</div>
      <p className="text-xs text-foreground-muted">{t("workPolicies.help.holidays")}</p>
      <p className="text-sm">{t("balancePolicies.v7.ramadanCalendarPath")}</p>
      <RamadanReadiness key={tick} tick={tick} />
      {data === null ? <p className="text-sm text-foreground-muted">{t("workPolicies.loading")}</p> : data.length === 0 ? <p className="text-sm text-foreground-muted">{t("workPolicies.noHolidays")}</p> : (
        <ul className="grid gap-2">{data.map((h) => (
          <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm" data-testid="wp-holiday-row">
            <span>{locale === "ar" && h.name_ar ? h.name_ar : h.name} <span className="text-xs text-foreground-muted" dir="ltr">{h.start_date}{h.end_date !== h.start_date ? ` → ${h.end_date}` : ""}{h.is_active ? "" : ` · ${t("workPolicies.inactive")}`}</span>{h.kind === "ramadan" ? <span className="text-xs text-foreground-muted"> · {t("workPolicies.ramadan")} · {h.confirmation_status === "confirmed" ? t("workPolicies.confirmed") : t("workPolicies.tentative")}</span> : null}</span>
            {canManage && <span className="flex gap-1"><Button variant="ghost" className="h-9 px-3" onClick={() => open(h)}>{t("workPolicies.edit")}</Button><Button variant="ghost" className="h-9 px-3" onClick={() => toggle(h)}>{h.is_active ? t("workPolicies.deactivate") : t("workPolicies.activate")}</Button></span>}
          </li>))}</ul>)}
      <Modal open={edit !== null} title={t("workPolicies.holiday")} onClose={() => setEdit(null)} pending={pending} footer={<Footer pending={pending} onSave={save} />}>
        <div className="grid gap-3"><ErrBox k={err} />
          <TextField id="wp-h-name" label={t("workPolicies.name")} value={f.name} onChange={(v) => setF((o) => ({ ...o, name: v }))} maxLength={255} />
          <TextField id="wp-h-name-ar" label={t("workPolicies.nameAr")} value={f.name_ar} onChange={(v) => setF((o) => ({ ...o, name_ar: v }))} maxLength={255} dir="rtl" />
          <div className="grid gap-3 sm:grid-cols-2"><TextField id="wp-h-start" label={t("workPolicies.from")} type="date" value={f.start_date} onChange={(v) => setF((o) => ({ ...o, start_date: v }))} /><TextField id="wp-h-end" label={t("workPolicies.to")} type="date" value={f.end_date} onChange={(v) => setF((o) => ({ ...o, end_date: v }))} /></div>
          {edit?.id === null ? <SelectField id="wp-h-kind" label={t("workPolicies.kindLabel")} value={f.kind} onChange={(v) => setF((o) => ({ ...o, kind: v }))} options={[{ value: "holiday", label: t("workPolicies.holiday") }, { value: "ramadan", label: t("workPolicies.ramadan") }]} /> : null}
          {f.kind === "ramadan" ? <CheckboxField id="wp-h-confirmed" label={t("workPolicies.confirmedHint")} checked={f.confirmation_status === "confirmed"} onChange={(v) => setF((o) => ({ ...o, confirmation_status: v ? "confirmed" : "tentative" }))} /> : null}
          {f.kind === "ramadan" && f.start_date ? <div className="grid gap-2"><Button variant="ghost" data-testid="wp-h-impact" onClick={async () => { const r = await wpCall("POST", "ramadan-impact", { id: edit?.id ?? undefined, start_date: f.start_date, end_date: f.end_date || f.start_date }); if (r.ok) setImpact((r.data as { impact: { pending_permission_requests: number; approved_permission_requests: number; months_with_shared_quota: string[] } }).impact); }}>{t("workPolicies.readiness.previewImpact")}</Button>{impact ? <div className="grid gap-1 rounded-lg border border-border p-3 text-sm" data-testid="wp-h-impact-result"><p>{t("workPolicies.readiness.impactPending")}: {impact.pending_permission_requests} · {t("workPolicies.readiness.impactApproved")}: {impact.approved_permission_requests}</p><p className="text-xs text-foreground-muted">{t("workPolicies.readiness.impactShared")}: {impact.months_with_shared_quota.length ? impact.months_with_shared_quota.join(", ") : "—"}</p></div> : null}</div> : null}
          <CheckboxField id="wp-h-active" label={t("workPolicies.active")} checked={f.is_active} onChange={(v) => setF((o) => ({ ...o, is_active: v }))} />
        </div>
      </Modal>
    </section>
  );
}

/* ---------------- Assignments ---------------- */
interface Asg { kind?: string; id: number; employee_id: number; employee_name: string; work_schedule_id: number; schedule_name: string; schedule_name_ar: string | null; effective_from: string; effective_to: string | null; reason: string | null }
function Assignments({ canAssign }: { canAssign: boolean }) {
  const today = useToday();
  const { t, locale } = useI18n();
  const [tick, setTick] = useState(0);
  const [lq, setLq] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Asg[] | null>(null);
  const [total, setTotal] = useState(0);
  const [failed, setFailed] = useState<number | null>(null);
  const PER = 25;
  useEffect(() => {
    let live = true;
    const h = setTimeout(() => {
      wpCall("GET", `assignments?page=${page}&per_page=${PER}${lq.trim() ? `&q=${encodeURIComponent(lq.trim())}` : ""}`).then((r) => {
        if (!live) return;
        if (r.ok) { const b = r.data as { data?: Asg[]; meta?: { total?: number } }; setData(b.data ?? []); setTotal(b.meta?.total ?? 0); setFailed(null); } else setFailed(r.status);
      });
    }, 200);
    return () => { live = false; clearTimeout(h); };
  }, [tick, page, lq]);
  const pages = Math.max(1, Math.ceil(total / PER));
  const sch = useLoad<Schedule>("schedules", tick);
  const { q, setQ, opts } = useEmployees();
  const [picked, setPicked] = useState<Record<number, string>>({});
  const [sid, setSid] = useState("");
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState("");
  const [reason, setReason] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [ended, setEnded] = useState<{ id: number; to: string } | null>(null);
  const ids = Object.keys(picked).map(Number);
  const save = useCallback(async () => {
    const r = await wpCall("POST", "assignments", { employee_ids: ids, work_schedule_id: Number(sid), effective_from: from, effective_to: to || null, ...(reason.trim() ? { reason } : {}) });
    if (!r.ok) { setErr(wpErrorKey(r)); return; }
    setErr(null); setPicked({}); setTick((x) => x + 1);
  }, [ids, sid, from, to, reason]);
  const end = async () => { if (!ended) return; const r = await wpCall("POST", `assignments/${ended.id}/end`, { effective_to: ended.to }); if (!r.ok) { setErr(wpErrorKey(r)); return; } setErr(null); setEnded(null); setTick((x) => x + 1); };
  const cancelAsg = async (id: number) => { const r = await wpCall("POST", `assignments/${id}/cancel`, {}); if (!r.ok) { setErr(wpErrorKey(r)); return false; } setErr(null); setTick((x) => x + 1); return true; };
  if (failed) return <Alert message={t(failed === 403 ? "workPolicies.err.forbidden" : "workPolicies.err.generic")} />;
  return (
    <section className="grid gap-3" data-testid="wp-assignments">
      <h2 className="text-sm font-semibold">{t("workPolicies.tabs.assignments")}</h2>
      <p className="text-xs text-foreground-muted">{t("workPolicies.help.assignments")}</p>
      <ErrBox k={err} />
      {canAssign && (
        <div className="grid gap-3 rounded-lg border border-border p-3">
          <SelectField id="wp-a-sched" label={t("workPolicies.schedule")} value={sid} onChange={setSid} options={[{ value: "", label: "-" }, ...(sch.data ?? []).filter((s) => s.kind === "standard" && (s.status === "upcoming" || s.status === "active")).map((s) => ({ value: String(s.id), label: s.name }))]} />
          <TextField id="wp-a-q" label={t("workPolicies.searchEmployee")} value={q} onChange={setQ} maxLength={60} />
          <ul className="grid max-h-48 gap-1 overflow-auto text-sm sm:grid-cols-2">{opts.map((o) => <li key={o.id}><CheckboxField id={`wp-a-e-${o.id}`} label={`${o.name} (${o.number})`} checked={o.id in picked} onChange={(v) => setPicked((p) => { const n = { ...p }; if (v) n[o.id] = o.name; else delete n[o.id]; return n; })} /></li>)}</ul>
          <p className="text-xs text-foreground-muted">{t("workPolicies.selected", { n: ids.length })}</p>
          <Dates from={from} to={to} setFrom={setFrom} setTo={setTo} />
          <TextField id="wp-a-reason" label={t("workPolicies.reason")} value={reason} onChange={setReason} maxLength={500} />
          <div><Button data-testid="wp-a-save" disabled={!sid || ids.length === 0} onClick={save}>{t("workPolicies.assign")}</Button></div>
        </div>)}
      <TextField id="wp-a-list-q" label={t("workPolicies.searchAssignments")} value={lq} onChange={(v) => { setLq(v); setPage(1); }} maxLength={60} />
      {data === null ? <p className="text-sm text-foreground-muted">{t("workPolicies.loading")}</p> : data.length === 0 ? <p className="text-sm text-foreground-muted">{t("workPolicies.noAssignments")}</p> : (
        <ul className="grid gap-2">{data.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm" data-testid="wp-assignment-row">
            <span>{a.employee_name} · {locale === "ar" && a.schedule_name_ar ? a.schedule_name_ar : a.schedule_name} <span className="text-xs text-foreground-muted" dir="ltr">{a.effective_from} → {a.effective_to ?? t("workPolicies.open")}</span></span>
            {canAssign && (a.effective_to === null || a.effective_to >= today) && <Button variant="ghost" className="h-9 px-3" onClick={() => setEnded({ id: a.id, to: today })}>{t("workPolicies.end")}</Button>}
            {canAssign && a.effective_from >= today && <CancelEntry testId="wp-assignment-cancel" detail={`${a.employee_name} · ${a.schedule_name} · ${a.effective_from}`} onConfirm={() => cancelAsg(a.id)} />}
          </li>))}</ul>)}
      <div className="flex items-center justify-between text-sm" data-testid="wp-pager">
        <Button variant="ghost" className="h-9 px-3" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>{t("workPolicies.prev")}</Button>
        <span>{t("workPolicies.pageOf", { page, pages })}</span>
        <Button variant="ghost" className="h-9 px-3" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>{t("workPolicies.next")}</Button>
      </div>
      <Modal open={ended !== null} title={t("workPolicies.endAssignment")} onClose={() => setEnded(null)} footer={<Footer pending={false} onSave={end} />}>
        <TextField id="wp-end" label={t("workPolicies.to")} type="date" value={ended?.to ?? ""} onChange={(v) => setEnded((o) => (o ? { ...o, to: v } : o))} />
      </Modal>
    </section>
  );
}
