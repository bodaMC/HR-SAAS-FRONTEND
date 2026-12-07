import { redirect } from "next/navigation";
import { Attendance } from "@/components/attendance/attendance";
import { RestrictedPage } from "@/components/restricted-page";
import { ClearSession } from "@/components/clear-session";
import { Alert } from "@/components/ui/alert";
import { can } from "@/lib/access";
import { getI18n } from "@/lib/i18n/server";
import { requireSession } from "@/lib/server/guard";

export const dynamic = "force-dynamic";

export default async function AttendancePage() {
  const session = await requireSession();
  const { t } = await getI18n();
  if (!session.ok) {
    if (session.reason === "no-token") redirect("/login");
    if (session.reason === "expired" || session.reason === "inactive") return <ClearSession notice={session.reason} />;
    return <Alert message={t("dashboard.serviceUnavailable")} />;
  }
  if (!can(session.caps, "attendance.view")) {
    return <RestrictedPage title={t("access.restricted.title")} body={t("access.restricted.body")} />;
  }
  return <Attendance manage={can(session.caps, "attendance.import.manage")} />;
}
