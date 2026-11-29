import { redirect } from "next/navigation";
import { fetchEligibility } from "@/lib/server/api";
import { requireSession } from "@/lib/server/guard";
import { getI18n } from "@/lib/i18n/server";
import { ClearSession } from "@/components/clear-session";
import { Alert } from "@/components/ui/alert";
import { MyProjects, type MineRow } from "@/components/projects/my-projects";

export const dynamic = "force-dynamic";

export default async function MyProjectsPage() {
  const session = await requireSession();
  const { t } = await getI18n();
  if (!session.ok) {
    if (session.reason === "no-token") redirect("/login");
    if (session.reason === "expired") return <ClearSession notice="expired" />;
    if (session.reason === "inactive") return <ClearSession notice="inactive" />;
    return (<main className="flex min-h-dvh items-center justify-center bg-background px-6"><div className="w-full max-w-md"><Alert message={t("dashboard.serviceUnavailable")} /></div></main>);
  }
  const res = await fetchEligibility<{ data: MineRow[] }>(session.token, "/me/projects");
  return (
    <div className="mx-auto w-full max-w-5xl min-w-0">
      <h1 className="mb-4 text-xl font-bold text-foreground">{t("projects.mine.title")}</h1>
      {!res.ok || !Array.isArray(res.data?.data) ? <p data-testid="projects-unavailable" className="rounded-xl border border-border bg-surface p-6 text-sm text-foreground-muted">{t("projects.unavailable")}</p> : <MyProjects rows={res.data.data} />}
    </div>
  );
}
