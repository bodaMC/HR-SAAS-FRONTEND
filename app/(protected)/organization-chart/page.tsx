import { redirect } from "next/navigation";
import { can } from "@/lib/access";
import { RestrictedPage } from "@/components/restricted-page";
import { fetchOrg } from "@/lib/server/api";
import { requireSession } from "@/lib/server/guard";
import { getI18n } from "@/lib/i18n/server";
import { ClearSession } from "@/components/clear-session";
import { Alert } from "@/components/ui/alert";
import { parseChart } from "@/lib/org/types";

export const dynamic = "force-dynamic";

import { OrgChartView } from "@/components/organization/org-chart";

/** Organization Chart: any signed-in current employee (privacy-safe read model). Reporting changes need organization.reporting.manage. */
export default async function OrganizationChartPage() {
  const session = await requireSession();
  const { t } = await getI18n();
  if (!session.ok) {
    if (session.reason === "no-token") redirect("/login");
    if (session.reason === "expired") return <ClearSession notice="expired" />;
    if (session.reason === "inactive") return <ClearSession notice="inactive" />;
    return (<main className="flex min-h-dvh items-center justify-center bg-background px-6"><div className="w-full max-w-md"><Alert message={t("dashboard.serviceUnavailable")} /></div></main>);
  }
  const res = await fetchOrg(session.token, "/chart");
  if (res.status === 403) return <RestrictedPage title={t("org.chart.restrictedTitle")} body={t("org.chart.restrictedBody")} />;
  const chart = res.ok ? parseChart(res.data) : null;
  const canEditor = can(session.caps, "organization.positions.manage", "organization.assignments.manage", "organization.reporting.manage", "organization.history.view");
  return (
    <div className="mx-auto w-full max-w-[110rem] min-w-0" data-testid="org-chart-page">
      <h1 className="text-xl font-bold text-foreground">{t("org.chart.title")}</h1>
      <p className="mb-4 mt-1 text-sm text-foreground-muted">{t("org.chart.subtitle")}</p>
      {chart === null ? (
        <p data-testid="org-unavailable" className="rounded-xl border border-border bg-surface p-6 text-sm text-foreground-muted">{t("org.chart.unavailable")}</p>
      ) : (
        <OrgChartView chart={chart} perms={{ canReparent: can(session.caps, "organization.reporting.manage"), canEditor, canPositions: can(session.caps, "organization.positions.manage"), canAssign: can(session.caps, "organization.assignments.manage"), canHistory: can(session.caps, "organization.history.view") }} />
      )}
    </div>
  );
}
