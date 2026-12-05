import { redirect } from "next/navigation";
import { requireSession } from "@/lib/server/guard";
import { getI18n } from "@/lib/i18n/server";
import { can } from "@/lib/access";
import { ClearSession } from "@/components/clear-session";
import { Alert } from "@/components/ui/alert";
import { BalanceAccounts } from "@/components/approvals/balance-accounts";

export const dynamic = "force-dynamic";

export default async function MyBalancesPage() {
  const session = await requireSession();
  const { t } = await getI18n();
  if (!session.ok) {
    if (session.reason === "no-token") redirect("/login");
    if (session.reason === "expired" || session.reason === "inactive") return <ClearSession notice={session.reason} />;
    return <Alert message={t("dashboard.serviceUnavailable")} />;
  }
  return <div className="mx-auto grid w-full max-w-5xl gap-4"><h1 className="text-xl font-bold">{t("balancePolicies.account.title")}</h1>
    <BalanceAccounts correct={can(session.caps,"requests.correct")} manage={can(session.caps, "balances.manage")} awards={can(session.caps, "balances.awards.manage")} viewOthers={can(session.caps, "balances.view")} imports={can(session.caps,"balances.import.manage")} />
  </div>;
}
