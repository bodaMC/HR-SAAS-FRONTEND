import { redirect } from "next/navigation";
import { can } from "@/lib/access";
import { RestrictedPage } from "@/components/restricted-page";
import { fetchEligibility } from "@/lib/server/api";
import { requireSession } from "@/lib/server/guard";
import { getI18n } from "@/lib/i18n/server";
import { ClearSession } from "@/components/clear-session";
import { Alert } from "@/components/ui/alert";
import { ProjectsList, type ListMeta } from "@/components/projects/projects-list";
import type { ProjectBrief } from "@/lib/projects/client";

export const dynamic = "force-dynamic";

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requireSession();
  const { t } = await getI18n();
  if (!session.ok) {
    if (session.reason === "no-token") redirect("/login");
    if (session.reason === "expired") return <ClearSession notice="expired" />;
    if (session.reason === "inactive") return <ClearSession notice="inactive" />;
    return (<main className="flex min-h-dvh items-center justify-center bg-background px-6"><div className="w-full max-w-md"><Alert message={t("dashboard.serviceUnavailable")} /></div></main>);
  }
  const sp = await searchParams;
  const one = (k: string) => { const v = sp[k]; return typeof v === "string" ? v : ""; };
  const q = new URLSearchParams();
  const status = one("status"); if (["draft", "active", "on_hold", "completed", "cancelled", "archived", "legacy"].includes(status)) q.set("status", status);
  const search = one("q").slice(0, 100); if (search) q.set("q", search);
  const page = one("page"); if (/^[1-9]\d{0,3}$/.test(page)) q.set("page", page);
  q.set("per_page", "25");
  const res = await fetchEligibility<{ data: ProjectBrief[]; meta: ListMeta }>(session.token, `/projects?${q.toString()}`);
  if (!res.ok && res.status === 403) return <RestrictedPage title={t("access.restricted.title")} body={t("access.restricted.body")} />;
  return (
    <div className="mx-auto w-full max-w-5xl min-w-0">
      <h1 className="text-xl font-bold text-foreground">{t("projects.title")}</h1>
      <p className="mb-4 mt-1 text-sm text-foreground-muted">{t("projects.subtitle")}</p>
      {!res.ok || !Array.isArray(res.data?.data) ? (
        <p data-testid="projects-unavailable" className="rounded-xl border border-border bg-surface p-6 text-sm text-foreground-muted">{t("projects.unavailable")}</p>
      ) : (
        <ProjectsList rows={res.data.data} meta={res.data.meta} canCreate={can(session.caps, "projects.create")} query={{ q: search, status: q.get("status") ?? "" }} />
      )}
    </div>
  );
}
