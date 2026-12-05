"use client";

import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n/client";
import { apCall } from "@/lib/approvals/client";
import { Button } from "@/components/ui/button";
import { SelectField, TextAreaField, TextField } from "@/components/ui/form-controls";
import { ErrBox, OkBox } from "./shared";

export function BalanceAdministrative({ employee, rows, onSaved, awards, emergency, cancelTarget }: { employee: string; rows: {id: number; kind: string; amount: string; can_cancel?: boolean}[]; onSaved: () => void; awards:boolean; emergency:boolean; cancelTarget?: number | null }) {
  const { t } = useI18n(); const label = (key: string) => t(`balancePolicies.operations.${key}`);
  const [kind, setKind] = useState("admin_deduction"), [unit, setUnit] = useState("days"), [amount, setAmount] = useState("");
  const [date, setDate] = useState(""), [period, setPeriod] = useState(""), [reason, setReason] = useState(""), [approval, setApproval] = useState(""), [currency, setCurrency] = useState("EGP"), [cancelId, setCancelId] = useState("");
  const [busy, setBusy] = useState(false), [failed, setFailed] = useState(false), [ok, setOk] = useState(false);
  const [request, setRequest] = useState(""), [worked, setWorked] = useState(""), [proof, setProof] = useState(""), [note, setNote] = useState("");
  const submitting = useRef(false), actionKey = useRef<string|null>(null);
  useEffect(() => { if (cancelTarget) setCancelId(String(cancelTarget)); }, [cancelTarget]);
  async function run(path: string, body: object) {
    if (submitting.current) return;
    submitting.current=true;
    setBusy(true); setFailed(false); setOk(false);
    const response = await apCall("POST", path, body); setBusy(false); submitting.current=false;
    if (!response.ok) { setFailed(true); return; }
    setOk(true); setCancelId("");
    if (path === "balances/administrative") {actionKey.current=null;setAmount("");setNote("");}
    onSaved();
  }
  const reward = kind === "admin_reward";
  return <section className="grid gap-3 rounded-xl border border-border bg-surface p-4" id="balance-administrative" data-testid="balance-administrative">
    <ErrBox k={failed ? "balancePolicies.failed" : null} /><OkBox k={ok ? "balancePolicies.operations.saved" : null} />
    {awards ? <><h2>{label("title")}</h2><p>{label("noSalary")}</p><p>{label("historical")}</p>
    <SelectField id="bad-kind" label={label("kind")} value={kind} onChange={setKind} options={[{value:"admin_deduction",label:label("deduction")},{value:"admin_reward",label:label("reward")}]} />
    {!reward ? <SelectField id="bad-unit" label={label("unit")} value={unit} onChange={setUnit} options={[{value:"days",label:label("days")},{value:"minutes",label:label("minutes")}]} /> : <TextField id="bad-currency" label={label("currencyCode")} value={currency} onChange={setCurrency} maxLength={3} />}
    <TextField id="bad-amount" type="number" label={label("amount")} value={amount} onChange={setAmount} />
    <TextField id="bad-date" type="date" label={label("effective")} value={date} onChange={setDate} />
    <TextField id="bad-period" type="month" label={label("period")} value={period} onChange={setPeriod} />
    {reward ? <TextAreaField id="bad-approval" label={label("approval")} value={approval} onChange={setApproval} required /> : null}
    <TextAreaField id="bad-reason" label={label("reason")} value={reason} onChange={setReason} required />
    <TextAreaField id="bad-note" label={label("internalNote")} value={note} onChange={setNote} />
    <p className="text-xs text-foreground-muted">{label("internalNoteHint")}</p>
    <Button type="button" disabled={busy || !date || !period || !amount || reason.trim().length < 5 || (reward && approval.trim().length < 10)} onClick={() => void run("balances/administrative", {employee_id:employee ? Number(employee) : null, kind, unit:reward ? "currency" : unit, amount, currency:reward ? currency : null, effective_date:date, payroll_period:period, reason, approval_reference:reward ? approval : null, internal_note:note.trim() ? note : null, source_key:(actionKey.current ??= crypto.randomUUID())})}>{label("record")}</Button>
    <SelectField id="bad-cancel" label={label("chooseCancellation")} value={cancelId} onChange={setCancelId} options={[{value:"",label:label("noCancellation")},...rows.filter(row=>row.can_cancel).map(row=>({value:String(row.id),label:`#${row.id} · ${row.amount}`}))]} />
    <Button type="button" variant="ghost" disabled={busy || !cancelId || reason.trim().length < 5} onClick={() => void run(`balances/administrative/${cancelId}/cancel`, {reason})}>{label("cancel")}</Button>
    </> : null}
    {emergency ? <><h2>{label("emergency")}</h2><p>{label("emergencyNote")}</p>
    <TextField id="bad-request" type="number" label={label("request")} value={request} onChange={setRequest} />
    <TextField id="bad-worked" type="number" label={label("worked")} value={worked} onChange={setWorked} />
    <TextAreaField id="bad-proof" label={label("proof")} value={proof} onChange={setProof} />
    {!awards ? <TextAreaField id="bad-emergency-reason" label={label("reason")} value={reason} onChange={setReason} required /> : null}
    <Button type="button" disabled={busy || !request || !worked || proof.trim().length < 10 || reason.trim().length < 5} onClick={() => void run(`balances/emergency/${request}`, {worked_minutes:Number(worked), evidence:proof, reason})}>{label("emergency")}</Button></> : null}
  </section>;
}
