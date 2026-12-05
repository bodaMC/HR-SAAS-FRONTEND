"use client";
import {useRef,useState} from "react";
import {useI18n} from "@/lib/i18n/client";
import {apCall} from "@/lib/approvals/client";
import {Button} from "@/components/ui/button";
import {SelectField,TextAreaField,TextField} from "@/components/ui/form-controls";
import {ErrBox,OkBox} from "./shared";

const counters:Record<string,string[]>={annual:["allocated_days","carried_over_days","used_days","pending_days"],casual:["used_quota_days","pending_quota_days"],sick:["policy_threshold_days","used_sick_days"],regular:["normal_used_hours","normal_pending_hours"],compensatory:["total_earned_hours","used_as_permission_hours","pending_permission_hours","converted_to_leave_hours"],overtime:["earned_minutes","used_minutes","pending_minutes"]};
export type CorrectionEffects={years:{year:number;remaining:string;carried:string}[];sick_payroll_days:string};
export function BalanceCorrectionEffects({effects}:{effects?:CorrectionEffects}){
  const {t,locale}=useI18n();if(!effects)return null;const n=(value:string)=>new Intl.NumberFormat(locale,{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(value));
  return <div className="grid gap-1 rounded-lg border border-border p-3" data-testid="balance-correction-effects"><p>{t("balancePolicies.tools.afterReconciliation")}</p>{effects.years.map(row=><p key={row.year}>{row.year}: {t("balancePolicies.remaining")}: <span title={row.remaining}>{n(row.remaining)}</span> · {t("balancePolicies.account.carried")}: <span title={row.carried}>{n(row.carried)}</span></p>)}<p>{t("balancePolicies.tools.sickPayroll")}: <span title={effects.sick_payroll_days}>{n(effects.sick_payroll_days)}</span> {t("balancePolicies.account.days")}</p></div>;
}
export function BalanceTools({employee,year,onSaved,correct}:{employee:string;year:number;onSaved:()=>void;correct:boolean}) {
  const {t,locale}=useI18n();const l=(key:string)=>t(`balancePolicies.tools.${key}`);const n=(value:unknown)=>new Intl.NumberFormat(locale,{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(value));
  const [action,setAction]=useState("counter"),[bucket,setBucket]=useState("annual"),[field,setField]=useState("allocated_days"),[delta,setDelta]=useState("");
  const [date,setDate]=useState(""),[month,setMonth]=useState(""),[reason,setReason]=useState(""),[evidence,setEvidence]=useState(""),[period,setPeriod]=useState(""),[subject,setSubject]=useState(""),[ack,setAck]=useState(false);
  const [target,setTarget]=useState("compensatory"),[reference,setReference]=useState("");
  const [preview,setPreview]=useState<Record<string,unknown>|null>(null),[busy,setBusy]=useState(false),[failed,setFailed]=useState(false),[saved,setSaved]=useState(false);
  const lock=useRef(false);const [key,setKey]=useState("");
  function invalidate(){setPreview(null);setKey("");setSaved(false);}
  const update=(setter:(v:string)=>void)=>(value:string)=>{setter(value);invalidate();};
  async function run(confirm:boolean){
    if(lock.current)return;lock.current=true;setBusy(true);setFailed(false);setSaved(false);const sourceKey=key||crypto.randomUUID();setKey(sourceKey);
    const path=action==="worked"?"balances/worked-time":action==="workedReverse"?`balances/worked-time/${subject}/reverse`:action==="counter"?"balances/counter-adjustments":action==="exit"?"balances/end-service":action==="debt"?"balances/debt":action==="debtCancel"?`balances/debt/${subject}/cancel`:action==="reconcile"?"balances/reconcile-rates":`balances/absence/${subject}${action==="reversal"?"/reverse":""}`;
    const body={employee_id:employee?Number(employee):null,year,month:month?Number(month):null,reason,evidence,source_key:sourceKey,confirm,...(action==="worked"?{target,source_reference:reference,worked_minutes:Number(delta),effective_date:date,confirmed_unpaid:ack}:{}),
      ...(action==="counter"?{bucket,field,delta,effective_date:date,confirmed_unpaid:ack}:action==="exit"?{last_day:date}:action==="debt"?{request_id:Number(subject),amount:delta,effective_date:date,payroll_period:period}:action==="reconcile"?{as_of:date}:{payroll_period:period,confirm_actual_absence:ack})};
    const result=await apCall("POST",path,body);lock.current=false;setBusy(false);
    if(!result.ok){setFailed(true);return;}
    const data=(result.data as {data:Record<string,unknown>}).data;
    if(!confirm && !["reversal","debtCancel","workedReverse"].includes(action))setPreview(data);else{invalidate();setSaved(true);onSaved();}
  }
  const canPreview=reason.trim().length>=5 && (action==="worked"?date&&delta&&reference.length>=5&&evidence.length>=10&&ack:action==="counter"?date&&delta&&(bucket!=="regular"||month)&&(bucket!=="overtime"||ack&&evidence.length>=10):["exit","reconcile"].includes(action)?date:action==="debt"?subject&&date&&period&&delta:subject&&ack&&period&&evidence.length>=10);
  const blocked=Array.isArray(preview?.blocked)&&preview.blocked.length>0 || Array.isArray(preview?.blocked_dates)&&preview.blocked_dates.length>0;
  const values=["before","after","known_actual_entitlement_days","unearned_days","annual_remaining_days","annual_deduction_days","annual_payable_days","compensatory_payable_minutes","amount"];
  return <section className="grid gap-3 rounded-xl border border-border bg-surface p-4" data-testid="balance-tools"><h2>{l("title")}</h2>
    <ErrBox k={failed?"balancePolicies.tools.failed":null}/><OkBox k={saved?"balancePolicies.tools.saved":null}/>
    <SelectField id="bt-action" label={l("action")} value={action} onChange={update(setAction)} options={["counter","worked","workedReverse","exit","absence","reversal","debt","debtCancel","reconcile"].filter(value=>correct||!["absence","reversal"].includes(value)).map(value=>({value,label:l(value)}))}/>
    {action==="worked"?<><SelectField id="bt-target" label={l("bucket")} value={target} onChange={update(setTarget)} options={["compensatory","overtime"].map(value=>({value,label:l(value)}))}/><TextField id="bt-reference" label={l("sourceReference")} value={reference} onChange={update(setReference)}/><TextField id="bt-minutes" label={l("workedMinutes")} type="number" value={delta} onChange={update(setDelta)}/><TextAreaField id="bt-work-proof" label={l("evidence")} value={evidence} onChange={update(setEvidence)}/><label><input type="checkbox" checked={ack} onChange={e=>{setAck(e.target.checked);invalidate();}}/> {l("unpaid")}</label></>:null}
    {action==="counter"?<><SelectField id="bt-bucket" label={l("bucket")} value={bucket} onChange={v=>{setBucket(v);setField(counters[v][0]);invalidate();}} options={Object.keys(counters).map(value=>({value,label:l(value)}))}/>
      <SelectField id="bt-field" label={l("field")} value={field} onChange={update(setField)} options={counters[bucket].map(value=>({value,label:l(value)}))}/>
      <TextField id="bt-delta" label={l("delta")} type="number" value={delta} onChange={update(setDelta)}/>
      {bucket==="regular"?<TextField id="bt-month" label={l("month")} type="number" value={month} onChange={update(setMonth)}/>:null}
      {bucket==="overtime"?<><TextAreaField id="bt-proof" label={l("evidence")} value={evidence} onChange={update(setEvidence)}/><label><input type="checkbox" checked={ack} onChange={e=>{setAck(e.target.checked);invalidate();}}/> {l("unpaid")}</label></>:null}</>:null}
    {action==="exit"?<p>{l("lastNote")}</p>:null}
    {action==="debt"?<><TextField id="bt-request" label={l("request")} type="number" value={subject} onChange={update(setSubject)}/><TextField id="bt-debt-amount" label={l("amount")} type="number" value={delta} onChange={update(setDelta)}/><TextField id="bt-debt-period" label={l("period")} type="month" value={period} onChange={update(setPeriod)}/></>:null}
    {["counter","worked","exit","reconcile","debt"].includes(action)?<TextField id="bt-date" label={l("date")} type="date" value={date} onChange={update(setDate)}/>:<><TextField id="bt-subject" label={l(action==="absence"?"request":"movement")} type="number" value={subject} onChange={update(setSubject)}/>
      {action==="absence"?<><TextField id="bt-period" label={l("period")} type="month" value={period} onChange={update(setPeriod)}/><TextAreaField id="bt-evidence" label={l("evidence")} value={evidence} onChange={update(setEvidence)}/><label><input type="checkbox" checked={ack} onChange={e=>{setAck(e.target.checked);invalidate();}}/> {l("actual")}</label></>:null}</>}
    <TextAreaField id="bt-reason" label={l("reason")} value={reason} onChange={update(setReason)} required/>
    {["reversal","debtCancel","workedReverse"].includes(action)?<Button disabled={busy||!subject||reason.length<5} onClick={()=>void run(true)}>{l("confirm")}</Button>:<Button disabled={busy||!canPreview} onClick={()=>void run(false)}>{l("preview")}</Button>}
    {preview?<div className="grid gap-2" data-testid="balance-tools-preview">{values.filter(k=>preview[k]!==undefined).map(k=><p key={k}>{l(k)}: <span title={String(preview[k])}>{n(preview[k])}</span></p>)}
      <BalanceCorrectionEffects effects={preview.effects as CorrectionEffects|undefined}/>
      {typeof preview.stored_unit==="string"?<p>{l("stored")}: {l(preview.stored_unit)}</p>:null}
      {Array.isArray(preview.dates)?<p>{l("dates")}: {preview.dates.join(", ")}</p>:null}
      {Array.isArray(preview.rows)?preview.rows.map((row:{from:string;to:string;amount:string},i:number)=><p key={i}>{l("policyDifference")}: {row.from} → {row.to}: {row.amount} {l("days")}</p>):null}
      {blocked?<div role="alert" className="text-danger"><p>{l("blocked")}</p>{Array.isArray(preview.blocked)?preview.blocked.map((code:string)=><p key={code}>{l(code)}</p>):null}{Array.isArray(preview.blocked_dates)?<p>{l("dates")}: {preview.blocked_dates.join(", ")}</p>:null}</div>:null}
      {Array.isArray(preview.excluded)&&preview.excluded.length?<div>{preview.excluded.map((code:string)=><p key={code}>{l(code)}</p>)}</div>:null}
      <Button disabled={busy||blocked} onClick={()=>void run(true)}>{l("confirm")}</Button></div>:null}
  </section>;
}
