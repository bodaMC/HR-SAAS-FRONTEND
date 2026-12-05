"use client";
import {useI18n} from "@/lib/i18n/client";
import {ErrBox,useLoad} from "./shared";
export function BalanceExceptions({year,tick}:{year:number;tick:number}){
  const {t}=useI18n();const l=(key:string)=>t(`balancePolicies.tools.${key}`);
  const {data,failed}=useLoad<{data:{employee_id:number;first_name:string;last_name:string;department_name:string|null;approved_requests:number;casual_exceptions:number}[]}>(`balances/exceptions?year=${year}`,tick);
  return <section className="overflow-x-auto rounded-xl border border-border p-4"><h2>{l("exceptionReport")}</h2><p>{l("currentDepartmentNote")}</p><ErrBox k={failed}/><table className="w-full text-sm"><thead><tr>{["employee","department","approvedExceptions","casualExceptions"].map(key=><th className="p-2 text-start" key={key}>{l(key)}</th>)}</tr></thead><tbody>{data?.data.map(row=><tr key={row.employee_id}><td className="p-2">{row.first_name} {row.last_name}</td><td className="p-2">{row.department_name??"—"}</td><td className="p-2">{row.approved_requests}</td><td className="p-2">{row.casual_exceptions}</td></tr>)}</tbody></table></section>;
}
