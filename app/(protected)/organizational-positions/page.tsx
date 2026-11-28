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

import { PositionsManager } from "@/components/organization/positions-manager";
import { parseList, validPositionRow, type OrgPositionRow } from "@/lib/org/types";

/** Organizational Positions administration (structured half of the Hybrid Editor). Needs at least one organization.* management permission. */
export default async function OrganizationalPositionsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requireSession();
  const { t } = await getI18n();
  if (!session.ok) {
    if (session.reason === "no-token") redirect("/login");
    if (session.reason === "expired") return <ClearSession notice="expired" />;
    if (session.reason === "inactive") return <ClearSession notice="inactive" />;
    return (<main className="flex min-h-dvh items-center justify-center bg-background px-6"><div className="w-full max-w-md"><Alert message={t("dashboard.serviceUnavailable")} /></div></main>);
  }
  const perms = {
    positions: can(session.caps, "organization.positions.manage"), assignments: can(session.caps, "organization.assignments.manage"),
    reporting: can(session.caps, "organization.reporting.manage"), history: can(session.caps, "organization.history.view"),
  };
  if (!perms.positions && !perms.assignments && !perms.reporting && !perms.history) {
    return <RestrictedPage title={t("access.restricted.title")} body={t("access.restricted.body")} />;
  }
  const sp = await searchParams;
  const one = (k: string) => { const v = sp[k]; return typeof v === "string" ? v : ""; };
  const q = new URLSearchParams();
  const status = one("status"); if (["active", "archived", "all"].includes(status)) q.set("status", status);
  const occ = one("occupancy"); if (occ === "vacant" || occ === "occupied") q.set("occupancy", occ);
  const dep = one("department_id"); if (/^[1-9]\d*$/.test(dep)) q.set("department_id", dep);
  const search = one("search").slice(0, 100); if (search) q.set("search", search);
  const page = one("page"); if (/^[1-9]\d{0,3}$/.test(page)) q.set("page", page);
  q.set("per_page", "25");
  const [list, chartRes] = await Promise.all([fetchOrg(session.token, `/positions?${q.toString()}`), fetchOrg(session.token, "/chart")]);
  const rows = list.ok ? parseList<OrgPositionRow>(list.data, validPositionRow) : null;
  const chart = chartRes.ok ? parseChart(chartRes.data) : null;
  const focus = one("focus");
  return (
    <div className="mx-auto w-full max-w-7xl min-w-0" data-testid="org-positions-page">
      <h1 className="text-xl font-bold text-foreground">{t("org.positions.title")}</h1>
      <p className="mb-4 mt-1 text-sm text-foreground-muted">{t("org.positions.subtitle")}</p>
      {rows === null || chart === null ? (
        <p data-testid="org-unavailable" className="rounded-xl border border-border bg-surface p-6 text-sm text-foreground-muted">{t("org.positions.unavailable")}</p>
      ) : (
        <PositionsManager rows={rows.data} meta={rows.meta} chart={chart} perms={perms} focusId={/^[1-9]\d*$/.test(focus) ? Number(focus) : null} />
      )}
    </div>
  );
}
