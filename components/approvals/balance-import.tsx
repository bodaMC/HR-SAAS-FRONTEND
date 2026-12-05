"use client";
import {useRef,useState} from "react";
import Link from "next/link";
import {useI18n} from "@/lib/i18n/client";
import {apCall,apErrorKey} from "@/lib/approvals/client";
import {Button} from "@/components/ui/button";
import {SelectField,TextAreaField,TextField} from "@/components/ui/form-controls";
import {ErrBox,OkBox,useLoad} from "./shared";
type Source={source_row:number;source_name:string;hire_date:string;source_values:Record<string,string|null>;source_checks?:{usage_components_agree:boolean;projection_arithmetic_agrees:boolean;unlabelled_components_require_attribution:boolean}};
type Preview={file_sha256:string;year:number;rows:Source[]};
type Person={uuid:string;name:string;hire_date:string|null};
type Row={id:number;source_name:string;hire_date:string|null;status:string;suggestions:Person[]};
const fields={annual_available:"current",annual_used:"used",annual_pending:"pending",annual_carried:"carried",casual_used:"casualUsed"};
export function BalanceImport(){
  const {t}=useI18n();const l=(key:string)=>t(`balancePolicies.tools.${key}`);
  const [file,setFile]=useState<File|null>(null),[preview,setPreview]=useState<Preview|null>(null),[amounts,setAmounts]=useState<Record<number,Record<string,string>>>({});
  const [date,setDate]=useState(""),[from,setFrom]=useState(""),[to,setTo]=useState(""),[reason,setReason]=useState(""),[ack,setAck]=useState(false),[replace,setReplace]=useState(false),[reverseApplied,setReverseApplied]=useState(false);
  const [mode,setMode]=useState("opening");
  const [batch,setBatch]=useState(""),[tick,setTick]=useState(0),[selected,setSelected]=useState<number[]>([]),[comparison,setComparison]=useState<{row_id:number;before:string;after:string}[]|null>(null);
  const [query,setQuery]=useState(""),[matches,setMatches]=useState<Record<number,string>>({}),[busy,setBusy]=useState(false),[failed,setFailed]=useState(false),[saved,setSaved]=useState(false),[problem,setProblem]=useState<string|null>(null);const lock=useRef(false);
  const {data:catalog}=useLoad<{batches:{id:number;as_of:string;status?:string}[]}>("balances/imports",tick);
  const {data:detail}=useLoad<{rows:Row[]}>(batch?`balances/imports/${batch}`:null,tick);
  const {data:employees}=useLoad<{data:Person[]}>(`balances/imports/employees?q=${encodeURIComponent(query)}`,0);
  /* UAT-01a: every refusal keeps the reason it came with, so a failed import says what to fix instead of nothing. */
  function problemKey(e:unknown){const m=e instanceof Error?e.message:"";return m.startsWith("approvals.")||m.startsWith("balancePolicies.")?m:m?`balancePolicies.tools.${m}`:null;}
  async function perform(operation:()=>Promise<void>){if(lock.current)return;lock.current=true;setBusy(true);setFailed(false);setSaved(false);setProblem(null);try{await operation();}catch(e){setProblem(problemKey(e));setFailed(true);}finally{lock.current=false;setBusy(false);}}
  async function upload(action:string,settings?:object){
    if(!file)throw Error("importFileMissing");const body=new FormData();body.set("file",file);body.set("action",action);if(settings)body.set("settings",JSON.stringify(settings));
    const r=await fetch("/api/approvals/balances/imports/xls",{method:"POST",body,cache:"no-store"});
    if(!r.ok){const body=await r.json().catch(()=>null) as {code?:string;message?:string}|null;throw Error(body?.code??"");}
    return (await r.json()).data;
  }
  async function post(path:string,body:object){const r=await apCall("POST",path,body);if(!r.ok)throw Error(apErrorKey(r));return (r.data as {data:unknown}).data;}
  async function inspect(){await perform(async()=>{setPreview(await upload("misrconsult_preview") as Preview);setAmounts({});setAck(false);});}
  async function stage(){await perform(async()=>{
    if(!preview)return;const result=await upload("misrconsult_stage",{file_sha256:preview.file_sha256,year:preview.year,as_of:date,covered_from:from,covered_to:to,mode,current_values_confirmed:ack,reason,
      reviewed_rows:preview.rows.map(row=>({source_row:row.source_row,usage_semantics_confirmed:ack,amounts:amounts[row.source_row]}))}) as {id:number};
    setBatch(String(result.id));setSelected([]);setComparison(null);setTick(v=>v+1);setPreview(null);setSaved(true);
  });}
  async function match(row:Row,skip=false){await perform(async()=>{const uuid=matches[row.id];await post(`balances/import-rows/${row.id}/match`,{employee_uuid:skip?null:uuid,confirm_employee_uuid:skip?null:uuid,skip,reason});setTick(v=>v+1);setComparison(null);setSaved(true);});}
  async function apply(confirm:boolean){await perform(async()=>{
    const result=await post(`balances/imports/${batch}/apply`,{row_ids:selected,reason,confirm,replace_existing:replace}) as {rows:{row_id:number;before:string;after:string}[]};
    if(!confirm)setComparison(result.rows);else{setComparison(null);setSelected([]);setTick(v=>v+1);setSaved(true);}
  });}
  /* UAT-02: a batch can be cancelled, and an applied row reversed, without leaving its postings behind. */
  async function cancelBatch(){await perform(async()=>{if(!batch)return;await post(`balances/imports/${batch}/cancel`,{reason,reverse_applied:reverseApplied});setBatch("");setReverseApplied(false);setTick(v=>v+1);setSaved(true);});}
  async function reverseRow(row:Row){await perform(async()=>{await post(`balances/import-rows/${row.id}/reverse`,{reason});setTick(v=>v+1);setSaved(true);});}
  const ready=preview?.rows.every(row=>Object.keys(fields).every(field=>!!amounts[row.source_row]?.[field]?.trim()));
  return <section className="grid gap-4 rounded-xl border border-border bg-surface p-4" data-testid="balance-import"><h2>{l("importTitle")}</h2><p>{l("importNote")}</p><p>{l("privateNote")}</p>
    <ErrBox k={failed&&!problem?"balancePolicies.tools.failed":null}/>{problem?<p role="alert" className="text-sm text-danger">{t(problem)}</p>:null}<OkBox k={saved?"balancePolicies.tools.saved":null}/>
    <label htmlFor="bi-file">{l("file")}</label><input id="bi-file" type="file" accept=".xls,application/vnd.ms-excel" onChange={e=>{setFile(e.target.files?.[0]??null);setPreview(null);setAck(false);}}/>
    <Button disabled={busy||!file||file.size>5*1024*1024} onClick={()=>void inspect()}>{l("parse")}</Button>
    <TextAreaField id="bi-reason" label={l("reason")} value={reason} onChange={v=>{setReason(v);setComparison(null);}} required/>
    {preview?<div className="grid gap-4" data-testid="balance-import-source"><p>{l("year")}: {preview.year}</p>
      <SelectField id="bi-mode" label={l("importMode")} value={mode} onChange={setMode} options={["opening","adjustment"].map(value=>({value,label:l(value)}))}/><TextField id="bi-asof" label={l("asOf")} type="date" value={date} onChange={setDate}/><TextField id="bi-from" label={l("from")} type="date" value={from} onChange={setFrom}/><TextField id="bi-to" label={l("to")} type="date" value={to} onChange={setTo}/>
      {preview.rows.map(row=><fieldset className="grid gap-2 rounded-lg border border-border p-3" key={row.source_row}><legend>{row.source_name} · {row.hire_date}</legend>
        <p>{l("projected")}: {row.source_values.projected_available} · {l("sourceUsed")}: {row.source_values.annual_used_summary} · {l("sickUsed")}: {row.source_values.sick_used}</p>
        {row.source_checks?.unlabelled_components_require_attribution?<p>{l("unlabelled")} W: {row.source_values.unlabelled_W??"—"} · X: {row.source_values.unlabelled_X??"—"}</p>:null}
        {row.source_checks&&(!row.source_checks.usage_components_agree||!row.source_checks.projection_arithmetic_agrees)?<p role="alert" className="text-danger">{l("sourceArithmetic")}</p>:null}
        {Object.entries(fields).map(([field,label])=><TextField key={field} id={`bi-${row.source_row}-${field}`} type="number" label={l(label)} value={amounts[row.source_row]?.[field]??""} onChange={value=>{setAmounts(old=>({...old,[row.source_row]:{...old[row.source_row],[field]:value}}));setAck(false);}}/>)}</fieldset>)}
      <label><input id="bi-reviewed" type="checkbox" checked={ack} onChange={e=>setAck(e.target.checked)}/> {l("reviewed")}</label><Button disabled={busy||!ready||!ack||!date||!from||!to||reason.length<5} onClick={()=>void stage()}>{l("stage")}</Button>
    </div>:null}
    <SelectField id="bi-batch" label={l("batches")} value={batch} onChange={v=>{setBatch(v);setSelected([]);setComparison(null);}} options={[{value:"",label:l("choose")},...(catalog?.batches??[]).map(row=>({value:String(row.id),label:`#${row.id} · ${row.as_of.slice(0,10)}`}))]}/>
    {batch?<><p>{l("partial")}</p>
      <div className="grid gap-2 rounded-lg border border-border p-3" data-testid="balance-import-status">
        <p className="text-sm font-semibold">{l("postingStatus")}: {l(`batchStatus.${catalog?.batches.find(row=>String(row.id)===batch)?.status ?? "staged"}`)}</p>
        <label><input id="bi-reverse-applied" type="checkbox" checked={reverseApplied} onChange={e=>setReverseApplied(e.target.checked)}/> {l("reverseApplied")}</label>
        <Button variant="ghost" disabled={busy||reason.length<5} onClick={()=>void cancelBatch()}>{l("cancelBatch")}</Button>
      </div><Link className="text-brand-accent underline" href="/employees/new">{l("create")}</Link><TextField id="bi-search" label={l("search")} value={query} onChange={setQuery}/>
      {(detail?.rows??[]).map(row=><fieldset className="grid gap-2 rounded-lg border border-border p-3" key={row.id}><legend>{row.source_name} · {row.hire_date?.slice(0,10)}</legend><p>{l("status")}: {l(row.status==="pending"?"pendingStatus":row.status)}</p>
        {row.status==="matched"?<label><input type="checkbox" checked={selected.includes(row.id)} onChange={e=>{setSelected(old=>e.target.checked?[...old,row.id]:old.filter(id=>id!==row.id));setComparison(null);}}/> {l("select")}</label>:null}
        {row.status==="applied"?<Button variant="ghost" disabled={busy||reason.length<5} onClick={()=>void reverseRow(row)}>{l("reverseRow")}</Button>:null}
        {!['applied','skipped'].includes(row.status)?<><SelectField id={`bi-match-${row.id}`} label={l("employee")} value={matches[row.id]??""} onChange={uuid=>setMatches(old=>({...old,[row.id]:uuid}))} options={[{value:"",label:l("choose")},...Array.from(new Map([...row.suggestions,...(employees?.data??[])].map(e=>[e.uuid,e])).values()).map(e=>({value:e.uuid,label:`${e.name} · ${e.hire_date?.slice(0,10)??""} · ${e.uuid}`}))]}/><Button disabled={busy||!matches[row.id]||reason.length<5} onClick={()=>void match(row)}>{l("match")}</Button><Button variant="ghost" disabled={busy||reason.length<5} onClick={()=>void match(row,true)}>{l("skip")}</Button></>:null}</fieldset>)}
      <label><input id="bi-replace" type="checkbox" checked={replace} onChange={e=>{setReplace(e.target.checked);setComparison(null);}}/> {l("replace")}</label><Button disabled={busy||!selected.length||reason.length<5} onClick={()=>void apply(false)}>{l("compare")}</Button>
      {comparison?<div data-testid="balance-import-comparison">{comparison.map(row=><p key={row.row_id}>#{row.row_id} · {l("beforeAvailable")}: {row.before} → {l("afterAvailable")}: {row.after}</p>)}<Button disabled={busy} onClick={()=>void apply(true)}>{l("apply")}</Button></div>:null}
    </>:null}
  </section>;
}
