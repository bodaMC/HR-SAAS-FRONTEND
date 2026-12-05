import { redirect } from "next/navigation";
import { requireSession } from "@/lib/server/guard";
import { getI18n } from "@/lib/i18n/server";
import { can } from "@/lib/access";
import { RestrictedPage } from "@/components/restricted-page";
import { ClearSession } from "@/components/clear-session";
import { Alert } from "@/components/ui/alert";
import { BalancePolicies } from "@/components/work-policies/balance-policies";

export const dynamic = "force-dynamic";

export default async function BalancePoliciesPage() {
  const session = await requireSession();
  const { t } = await getI18n();
  if (!session.ok) {
    if (session.reason === "no-token") redirect("/login");
    if (session.reason === "expired" || session.reason === "inactive") return <ClearSession notice={session.reason} />;
    return <Alert message={t("dashboard.serviceUnavailable")} />;
  }
  if (!can(session.caps, "balances.policies.view")) return <RestrictedPage title={t("access.restricted.title")} body={t("access.restricted.body")} />;
  return <div className="mx-auto grid w-full max-w-5xl gap-4"><h1 className="text-xl font-bold">{t("balancePolicies.title")}</h1>
    <p className="text-sm text-foreground-muted">{t("balancePolicies.subtitle")}</p>
    <BalancePolicies manage={can(session.caps, "balances.policies.manage")} />
  </div>;
}
