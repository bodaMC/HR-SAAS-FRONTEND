import { redirect } from "next/navigation";
import { requireSession } from "@/lib/server/guard";
import { getI18n } from "@/lib/i18n/server";
import { ClearSession } from "@/components/clear-session";
import { Alert } from "@/components/ui/alert";
import { ConversionCenter } from "@/components/compensatory/conversion-center";

export const dynamic = "force-dynamic";

/** UAT-09 (owner decision): the compensatory conversion screen, for HR and for the employee's own record. */
export default async function CompensatoryPage() {
  const session = await requireSession();
  const { t } = await getI18n();
  if (!session.ok) {
    if (session.reason === "no-token") redirect("/login");
    if (session.reason === "expired" || session.reason === "inactive") return <ClearSession notice={session.reason} />;
    return <Alert message={t("dashboard.serviceUnavailable")} />;
  }

  return <div className="mx-auto grid w-full max-w-5xl gap-4">
    <h1 className="text-xl font-bold">{t("balancePolicies.compensatoryCenterTitle")}</h1>
    <p className="text-sm text-foreground-muted">{t("balancePolicies.compensatoryCenterSubtitle")}</p>
    <ConversionCenter />
  </div>;
}
