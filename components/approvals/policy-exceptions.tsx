"use client";

import { useI18n } from "@/lib/i18n/client";
import type { PolicyException } from "@/lib/approvals/types";
import { balancePermissionsEn } from "@/lib/i18n/balance-permissions";

const known = ["insufficient_annual", "casual_limit", "early_service", "early_service_boundary_unconfirmed", "holiday_adjacency", "payment_basis_ineligible"];

export function PolicyExceptions({ items }: { items?: PolicyException[] }) {
  const { t } = useI18n();
  if (!items?.length) return null;
  return <div role="status" className="grid gap-2 rounded-lg border border-red-500 bg-red-50 p-3 text-sm text-red-900 dark:bg-red-950/40 dark:text-red-200" data-testid="policy-exceptions">
    {items.map((item, i) => <p key={`${item.code}-${i}`}>{t(["special_event_date_required","special_event_already_claimed","payment_basis_transition_requires_review"].includes(item.code)?`balancePolicies.tools.${item.code}`:Object.hasOwn(balancePermissionsEn.errors,item.code) ? `balancePolicies.permissions.errors.${item.code}` : `balancePolicies.warnings.${known.includes(item.code) ? item.code : "generic"}`)}
      {item.usage !== undefined ? <> {Number(item.usage).toFixed(2)} / {Number(item.cap).toFixed(2)} · {t("balancePolicies.previousExceptions")}: {item.previous_exceptions ?? 0}</> : null}
      {item.remaining !== undefined ? <> {t("balancePolicies.remaining")}: {Number(item.remaining).toFixed(2)}</> : null}
      {item.future_grants ? <><br />{t("balancePolicies.v7.futureBalanceNote")}
        {item.future_grants.map(grant => <span key={grant.from} className="block"><bdi>{grant.from}</bdi> · <bdi>{grant.amount === null ? "—" : Number(grant.amount).toFixed(2)}</bdi></span>)}
        <span className="block">{t("balancePolicies.v7.projectedRemaining")}: <bdi>{item.projected_remaining == null ? "—" : Number(item.projected_remaining).toFixed(2)}</bdi></span>
      </> : null}
    </p>)}
  </div>;
}

export function PermissionComponents({items}:{items?: {source:string;minutes:number;charged_minutes:string}[]|null}){
  const {t,locale}=useI18n();const valid=items?.filter(item=>["regular","compensatory","overtime","deduction"].includes(item.source));
  if(!valid?.length)return null;
  return <div className="grid gap-1 rounded-lg border border-border p-2 text-sm" data-testid="permission-components"><h3>{t("balancePolicies.permissions.components")}</h3>{valid.map(item=><p key={item.source}>{t(`balancePolicies.permissions.sources.${item.source}`)}: {item.minutes} {t("balancePolicies.permissions.minutes")} · {t("balancePolicies.permissions.charged")}: {new Intl.NumberFormat(locale,{maximumFractionDigits:2}).format(Number(item.charged_minutes))}</p>)}</div>;
}

export function LeaveEvidence({reference,date,attached}:{reference?:string|null;date?:string|null;attached?:boolean|null}){
  const {t}=useI18n();if(!reference&&!date&&!attached)return null;
  return <div className="text-sm">{reference?<p>{t("balancePolicies.operations.proof")}: {reference}</p>:null}{!reference&&attached?<p className="text-xs text-foreground-muted">{t("approvals.common.evidenceHeld")}</p>:null}{date?<p>{t("balancePolicies.operations.eventDate")}: {date.slice(0,10)}</p>:null}</div>;
}
