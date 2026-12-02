import { redirect } from "next/navigation";
import { requireSession } from "@/lib/server/guard";
import { getI18n } from "@/lib/i18n/server";
import { ClearSession } from "@/components/clear-session";
import { Alert } from "@/components/ui/alert";
import { can } from "@/lib/access";
import { MyRequests } from "@/components/approvals/my-requests";

export const dynamic = "force-dynamic";

export default async function MyRequestsPage() {
  const session = await requireSession();
  const { t } = await getI18n();
  if (!session.ok) {
    if (session.reason === "no-token") redirect("/login");
    if (session.reason === "expired") return <ClearSession notice="expired" />;
    if (session.reason === "inactive") return <ClearSession notice="inactive" />;
    return (<main className="flex min-h-dvh items-center justify-center bg-background px-6"><div className="w-full max-w-md"><Alert message={t("dashboard.serviceUnavailable")} /></div></main>);
  }
  return (
    <div className="mx-auto w-full max-w-5xl min-w-0">
      <h1 className="mb-1 text-xl font-bold text-foreground">{t("myRequests.title")}</h1>
      <p className="mb-4 text-sm text-foreground-muted">{t("myRequests.subtitle")}</p>
      <MyRequests canManageLeaveTypes={can(session.caps, "leave_types.manage")} />
    </div>
  );
}
