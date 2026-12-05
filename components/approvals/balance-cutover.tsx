"use client";

import { useRef, useState } from "react";
import { useI18n } from "@/lib/i18n/client";
import { apCall } from "@/lib/approvals/client";
import { Button } from "@/components/ui/button";
import { TextAreaField, TextField } from "@/components/ui/form-controls";
import { ErrBox, OkBox, useLoad } from "./shared";

type CutoverStatus = { active: boolean; cutover_date: string | null; activated_at: string | null; counts: { covered: number; post_cutover_hire: number; pending: number }; pending_employees: { employee_id: number; uuid: string; name: string; hire_date: string | null }[] };

export function BalanceCutover({ manage, onSaved }: { manage: boolean; onSaved: () => void }) {
  const { t } = useI18n(); const l = (key: string) => t(`balancePolicies.cutover.${key}`);
  const [tick, setTick] = useState(0);
  const { data: envelope, failed } = useLoad<{ data: CutoverStatus }>("balances/cutover", tick);
  const data = envelope?.data ?? null;
  const [date, setDate] = useState(""), [reason, setReason] = useState(""), [note, setNote] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false), [error, setError] = useState(false), [ok, setOk] = useState(false);
  const [preview, setPreview] = useState<{ adopted_employees: number; covered_by_opening: number; pending_opening: number } | null>(null);
  const lock = useRef(false);
  async function run(path: string, body: object) {
    if (lock.current) return null;
    lock.current = true; setBusy(true); setError(false); setOk(false);
    const result = await apCall("POST", path, body);
    lock.current = false; setBusy(false);
    if (!result.ok) { setError(true); return null; }
    setOk(true); setTick((v) => v + 1); onSaved();
    return result.data as { data: Record<string, unknown> };
  }
  async function activate(confirm: boolean) {
    const result = await run("balances/cutover/activate", { cutover_date: date, reason, confirm });
    if (result && !confirm) setPreview((result as { data: { adopted_employees: number; covered_by_opening: number; pending_opening: number } }).data);
    if (result && confirm) { setPreview(null); setDate(""); setReason(""); }
  }
  async function review(employeeId: number) {
    const result = await run(`balances/cutover/employees/${employeeId}/review`, { reason: note[employeeId] ?? "" });
    if (result) setNote((old) => ({ ...old, [employeeId]: "" }));
  }
  if (failed) return null;
  return <section className="grid gap-3 rounded-xl border border-border bg-surface p-4" data-testid="balance-cutover">
    <h2>{l("title")}</h2>
    <ErrBox k={error ? "balancePolicies.failed" : null} /><OkBox k={ok ? "balancePolicies.cutover.saved" : null} />
    {data === null ? <p className="text-sm text-foreground-muted">{l("loading")}</p> : <>
      <p><span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${data.active ? "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300" : "bg-surface-muted text-foreground-muted"}`}>{data.active ? l("statusActive") : l("statusInactive")}</span>{data.active ? <> <span dir="ltr">{data.cutover_date}</span></> : null}</p>
      {data.active ? <div className="grid gap-2">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-border p-3"><p className="text-xs text-foreground-muted">{l("covered")}</p><p className="text-2xl font-bold">{data.counts.covered}</p></div>
          <div className="rounded-xl border border-border p-3"><p className="text-xs text-foreground-muted">{l("postCutover")}</p><p className="text-2xl font-bold">{data.counts.post_cutover_hire}</p></div>
          <div className="rounded-xl border border-border p-3"><p className="text-xs text-foreground-muted">{l("pending")}</p><p className="text-2xl font-bold">{data.counts.pending}</p></div>
        </div>
        {data.counts.covered + data.counts.pending > 0 ? <div><div className="h-2 overflow-hidden rounded-full bg-surface-muted"><div className="h-full bg-green-600" style={{ width: `${Math.round((100 * data.counts.covered) / (data.counts.covered + data.counts.pending))}%` }} /></div><p className="text-xs text-foreground-muted">{l("progress")}: {Math.round((100 * data.counts.covered) / (data.counts.covered + data.counts.pending))}%</p></div> : null}
        {data.pending_employees.length ? <ul className="grid gap-2" data-testid="cutover-pending">{data.pending_employees.map((row) => (
          <li key={row.employee_id} className="grid gap-2 rounded-lg border border-border p-3">
            <p>{row.name} <span className="text-xs text-foreground-muted" dir="ltr">{row.hire_date ?? ""}</span></p>
            {manage ? <><TextAreaField id={`cutover-note-${row.employee_id}`} label={l("reviewReason")} value={note[row.employee_id] ?? ""} onChange={(v) => setNote((old) => ({ ...old, [row.employee_id]: v }))} required />
              <Button type="button" variant="ghost" disabled={busy || (note[row.employee_id] ?? "").trim().length < 10} onClick={() => void review(row.employee_id)}>{l("markReviewed")}</Button></> : null}
          </li>))}</ul> : <p className="rounded-lg border border-border bg-surface-muted px-3 py-2 text-sm text-foreground-muted" data-testid="cutover-none-pending">{l("noPending")}</p>}
      </div> : null}
      {!data.active && manage ? <div className="grid gap-3" data-testid="cutover-activate">
        <p className="text-xs text-foreground-muted">{l("activateNote")}</p>
        <TextField id="cutover-date" type="date" label={l("date")} value={date} onChange={(v) => { setDate(v); setPreview(null); }} />
        <TextAreaField id="cutover-reason" label={l("reason")} value={reason} onChange={(v) => { setReason(v); setPreview(null); }} required />
        <Button type="button" disabled={busy || !date || reason.trim().length < 5} onClick={() => void activate(false)}>{l("preview")}</Button>
        {preview ? <div className="grid gap-2 rounded-lg border border-border p-3" data-testid="cutover-preview">
          <p>{l("adopted")}: {preview.adopted_employees} · {l("covered")}: {preview.covered_by_opening} · {l("pending")}: {preview.pending_opening}</p>
          <Button type="button" disabled={busy} onClick={() => void activate(true)}>{l("confirm")}</Button>
        </div> : null}
      </div> : null}
    </>}
  </section>;
}
