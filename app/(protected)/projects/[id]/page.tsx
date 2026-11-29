import { notFound, redirect } from "next/navigation";
import { RestrictedPage } from "@/components/restricted-page";
import { fetchEligibility } from "@/lib/server/api";
import { requireSession } from "@/lib/server/guard";
import { getI18n } from "@/lib/i18n/server";
import { ClearSession } from "@/components/clear-session";
import { Alert } from "@/components/ui/alert";
import { ProjectDetail, type Detail } from "@/components/projects/project-detail";

export const dynamic = "force-dynamic";

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[1-9]\d{0,9}$/.test(id)) notFound();
  const session = await requireSession();
  const { t } = await getI18n();
  if (!session.ok) {
    if (session.reason === "no-token") redirect("/login");
    if (session.reason === "expired") return <ClearSession notice="expired" />;
    if (session.reason === "inactive") return <ClearSession notice="inactive" />;
    return (<main className="flex min-h-dvh items-center justify-center bg-background px-6"><div className="w-full max-w-md"><Alert message={t("dashboard.serviceUnavailable")} /></div></main>);
  }
  const res = await fetchEligibility<{ data: Detail }>(session.token, `/projects/${id}`);
  if (!res.ok && res.status === 404) notFound();
  if (!res.ok && res.status === 403) return <RestrictedPage title={t("access.restricted.title")} body={t("access.restricted.body")} />;
  if (!res.ok || !res.data?.data) return <p data-testid="projects-unavailable" className="rounded-xl border border-border bg-surface p-6 text-sm text-foreground-muted">{t("projects.unavailable")}</p>;
  return <div className="mx-auto w-full max-w-5xl min-w-0"><ProjectDetail detail={res.data.data} /></div>;
}
