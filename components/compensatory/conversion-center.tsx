"use client";

import { useDeferredValue, useState } from "react";
import { useI18n } from "@/lib/i18n/client";
import { apCall } from "@/lib/approvals/client";
import { Button } from "@/components/ui/button";
import { SelectField, TextAreaField, TextField } from "@/components/ui/form-controls";
import { ErrBox, OkBox, useLoad } from "@/components/approvals/shared";

type Ratio = { hours: number; minutes: number; source: string; policy_name?: string | null };
type HistoryRow = { id: number; hours_converted: string; leave_days_added: string; ratio_hours: string; created_at: string | null; reversed_at: string | null; reversal_reason: string | null; can_reverse: boolean };
type Payload = { employee_id: number | null; year?: number; ratio?: Ratio; available_hours?: string; annual_before?: string; history: HistoryRow[]; can_manage: boolean };
type Preview = { days: number; hours_needed: string; available_hours: string; ratio: Ratio; annual_before: string; annual_after: string; blocked: { code: string }[]; fingerprint: string };

/**
 * UAT-09 (owner decision): the authorized HR compensatory conversion surface.
 *
 * The ratio in force is shown before anything is written and says whether it is tenant policy or the scheduled
 * workday, the preview states the hours needed and the annual impact, the confirmation posts against that preview,
 * the history lists every conversion with the ratio it used, and a reversal is available only where it is safe.
 */
export function ConversionCenter() {
  const { t, locale } = useI18n();
  const label = (key: string) => t(`balancePolicies.${key}`);
  const n = (value: string | number | null | undefined) => value == null || value === "" ? "—" : new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value));

  const [employee, setEmployee] = useState("");
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [tick, setTick] = useState(0);
  const [days, setDays] = useState("1");
  const [reason, setReason] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [saved, setSaved] = useState<"converted" | "reversed" | null>(null);
  const [reverseOf, setReverseOf] = useState<HistoryRow | null>(null);
  const [reverseReason, setReverseReason] = useState("");

  const query = new URLSearchParams({ ...(employee ? { employee_id: employee } : {}), year });
  const { data, failed: loadFailed } = useLoad<Payload>(`compensatory-conversions?${query}`, tick);
  const { data: employees } = useLoad<{ data: { id: number; first_name: string; last_name: string }[] }>(data?.can_manage ? `balances/employees?q=${encodeURIComponent(deferredSearch)}` : null, 0);

  function invalidate() { setPreview(null); setKey(""); setSaved(null); }

  async function runPreview() {
    setBusy(true); setFailed(false); setSaved(null);
    const result = await apCall("POST", "compensatory-conversions/preview", { ...(employee ? { employee_id: Number(employee) } : {}), year: Number(year), days: Number(days) });
    setBusy(false);
    if (!result.ok) { setFailed(true); return; }
    setPreview((result.data as { data: Preview }).data);
  }

  async function runConvert() {
    const sourceKey = key || crypto.randomUUID(); setKey(sourceKey);
    setBusy(true); setFailed(false);
    const result = await apCall("POST", "compensatory-conversions", { ...(employee ? { employee_id: Number(employee) } : {}), year: Number(year), days: Number(days), source_key: sourceKey, reason, confirm: true, ...(preview ? { preview_fingerprint: preview.fingerprint } : {}) });
    setBusy(false);
    if (!result.ok) { setFailed(true); return; }
    invalidate(); setSaved("converted"); setTick(v => v + 1);
  }

  async function runReverse() {
    if (!reverseOf) return;
    setBusy(true); setFailed(false);
    const result = await apCall("POST", `compensatory-conversions/${reverseOf.id}/reverse`, { ...(employee ? { employee_id: Number(employee) } : {}), reason: reverseReason, confirm: true });
    setBusy(false);
    if (!result.ok) { setFailed(true); return; }
    setReverseOf(null); setReverseReason(""); setSaved("reversed"); setTick(v => v + 1);
  }

  const blocked = (preview?.blocked ?? []).length > 0;
  const ratio = data?.ratio;

  return <div className="grid gap-4" data-testid="conversion-center">
    <ErrBox k={failed ? "balancePolicies.compensatoryFailed" : loadFailed ? "balancePolicies.failed" : null} />
    <OkBox k={saved === "converted" ? "balancePolicies.compensatorySaved" : saved === "reversed" ? "balancePolicies.compensatoryReversedOk" : null} />

    {data && !data.employee_id ? <p role="status">{label(data.can_manage ? "v7.selectEmployeeBalance" : "v7.noEmployeeBalance")}</p> : null}
    <div className="grid gap-3 sm:grid-cols-2">
      {data?.can_manage ? <TextField id="cc-search" label={label("account.employee")} value={search} onChange={setSearch} /> : null}
      {data?.can_manage ? <SelectField id="cc-employee" label={label("account.employee")} value={employee}
        onChange={value => { setEmployee(value); invalidate(); }}
        options={[{ value: "", label: label("account.employee") }, ...(employees?.data ?? []).map(e => ({ value: String(e.id), label: `${e.first_name} ${e.last_name}` }))]} /> : null}
      <TextField id="cc-year" type="number" label={label("account.year")} value={year} onChange={value => { setYear(value); invalidate(); }} />
    </div>

    {ratio ? <section className="rounded-xl border border-border bg-surface p-4" data-testid="conversion-ratio">
      <h2>{label("compensatoryRatio")}</h2>
      <p className="text-2xl font-bold"><bdi dir="ltr">{n(ratio.hours)}</bdi> {label("v7.hours")} = 1 {label("account.days")}</p>
      <p className="text-sm text-foreground-muted">{label("compensatoryRatioSource")}: {ratio.source === "policy" ? `${label("compensatoryRatioPolicy")}${ratio.policy_name ? ` · ${ratio.policy_name}` : ""}` : label("compensatoryRatioSchedule")}</p>
      <p className="text-sm">{label("compensatoryAvailable")}: <bdi dir="ltr">{n(data?.available_hours)}</bdi></p>
      <p className="text-sm">{label("compensatoryAnnualNow")}: <bdi dir="ltr">{n(data?.annual_before)}</bdi></p>
    </section> : null}

    {data?.can_manage && data.employee_id ? <section className="grid gap-3 rounded-xl border border-border bg-surface p-4" data-testid="conversion-form">
      <h2>{label("compensatoryConvert")}</h2>
      <TextField id="cc-days" type="number" label={label("compensatoryDays")} value={days} onChange={value => { setDays(value); invalidate(); }} />
      <TextAreaField id="cc-reason" label={label("account.reason")} value={reason} onChange={value => { setReason(value); invalidate(); }} required />
      <Button type="button" disabled={busy || !days || reason.trim().length < 5} onClick={() => void runPreview()}>{label("compensatoryPreview")}</Button>
      {preview ? <div className="grid gap-1 rounded-lg border border-border p-3" data-testid="conversion-preview">
        <p>{label("compensatoryHoursNeeded")}: <bdi dir="ltr">{n(preview.hours_needed)}</bdi></p>
        <p>{label("compensatoryAnnualBefore")}: <bdi dir="ltr">{n(preview.annual_before)}</bdi> → {label("compensatoryAnnualAfter")}: <bdi dir="ltr">{n(preview.annual_after)}</bdi></p>
        {blocked ? <div role="alert" className="text-danger">{preview.blocked.map(row => <p key={row.code}>{label(row.code === "compensatory_balance_insufficient" ? "v7.insufficientCompensatory" : "compensatoryFailed")}</p>)}</div>
          : <Button type="button" disabled={busy} onClick={() => void runConvert()}>{label("compensatoryConfirm")}</Button>}
      </div> : null}
    </section> : null}

    <section className="rounded-xl border border-border bg-surface p-4" data-testid="conversion-history">
      <h2>{label("compensatoryHistory")}</h2>
      {!data?.history.length ? <p className="text-sm text-foreground-muted">{label("compensatoryNoHistory")}</p> : <ol className="grid gap-2">
        {data.history.map(row => <li key={row.id} className="grid gap-1 rounded-lg border border-border px-3 py-2">
          <p className="text-xs text-foreground-muted" dir="ltr">{row.created_at?.slice(0, 10) ?? "—"}</p>
          <p className="text-sm">{label("compensatoryDaysConverted")}: <bdi dir="ltr">{n(row.leave_days_added)}</bdi> · {label("compensatoryHoursUsed")}: <bdi dir="ltr">{n(row.hours_converted)}</bdi> · {label("compensatoryRatioUsed")}: <bdi dir="ltr">{n(row.ratio_hours)}</bdi></p>
          {row.reversed_at ? <p className="text-xs text-foreground-muted">{label("compensatoryReversed")} · <span dir="ltr">{row.reversed_at.slice(0, 10)}</span>{row.reversal_reason ? ` · ${row.reversal_reason}` : ""}</p> : null}
          {row.can_reverse && data.can_manage ? (reverseOf?.id === row.id
            ? <div className="grid gap-2"><TextAreaField id={`cc-reverse-reason-${row.id}`} label={label("account.reason")} value={reverseReason} onChange={setReverseReason} required />
              <div className="flex gap-2"><Button type="button" disabled={busy || reverseReason.trim().length < 5} onClick={() => void runReverse()}>{label("compensatoryReverseConfirm")}</Button>
                <Button type="button" variant="ghost" disabled={busy} onClick={() => { setReverseOf(null); setReverseReason(""); }}>{label("account.back")}</Button></div></div>
            : <Button type="button" variant="ghost" disabled={busy} onClick={() => { setReverseOf(row); setReverseReason(""); }}>{label("compensatoryReverse")}</Button>) : null}
        </li>)}
      </ol>}
    </section>
  </div>;
}
