import { notFound, redirect } from "next/navigation";
import { fetchDepartments, fetchEmployee, fetchEmployees, fetchJobTitles } from "@/lib/server/api";
import { can } from "@/lib/access";
import { emptyCollection } from "@/lib/server/empty";
import { requireSession } from "@/lib/server/guard";
import {
  validCollection,
  validDepartmentRecord,
  validEmployeeRecord,
  validJobTitleRecord,
  validSingle,
} from "@/lib/server/records";
import { getI18n } from "@/lib/i18n/server";
import { ClearSession } from "@/components/clear-session";
import { Alert } from "@/components/ui/alert";
import { EmployeeForm } from "@/components/org/employee-form";
import type { ApiDepartment, ApiEmployee, ApiJobTitle } from "@/lib/types";

import { ManagerScopePanel, CompatibilityReport } from "@/components/org/eligibility-panels";

export const dynamic = "force-dynamic";

export default async function EditEmployeePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requireSession();
  const { t } = await getI18n();
  if (!session.ok) {
    if (session.reason === "no-token") redirect("/login");
    if (session.reason === "expired") return <ClearSession notice="expired" />;
    if (session.reason === "inactive") return <ClearSession notice="inactive" />;
    return (
      <main className="flex min-h-dvh items-center justify-center bg-background px-6">
        <div className="w-full max-w-md">
          <Alert message={t("dashboard.serviceUnavailable")} />
        </div>
      </main>
    );
  }

  const canManage = can(session.caps, "employees.update");
  if (!canManage) {
    return (
      <div className="mx-auto w-full max-w-2xl">
        <Alert message={t("employeeForm.forbidden")} />
      </div>
    );
  }

  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();

  const [employeeRes, departments, jobTitles, employees] = await Promise.all([
    fetchEmployee(session.token, id),
    can(session.caps, "departments.view") ? fetchDepartments(session.token) : Promise.resolve(emptyCollection<ApiDepartment>()),
    can(session.caps, "job_titles.view") ? fetchJobTitles(session.token) : Promise.resolve(emptyCollection<ApiJobTitle>()),
    fetchEmployees(session.token),
  ]);
  const result = validSingle<ApiEmployee>(employeeRes, validEmployeeRecord);
  if (result && "notFound" in result) notFound();
  const deps = validCollection<ApiDepartment>(departments, validDepartmentRecord);
  const jobs = validCollection<ApiJobTitle>(jobTitles, validJobTitleRecord);
  const emps = validCollection<ApiEmployee>(employees, validEmployeeRecord);
  if (result === null || deps === null || jobs === null || emps === null) {
    return (
      <div className="mx-auto w-full max-w-2xl">
        <Alert message={t("employeeForm.unavailable")} />
      </div>
    );
  }

  if (result.value.is_self) {
    return (
      <div className="mx-auto w-full max-w-2xl" data-testid="edit-self-blocked">
        <Alert message={t("employeeForm.selfEditBlocked")} />
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-6xl min-w-0">
      <EmployeeForm
        mode="edit"
        employee={result.value}
        departments={deps}
        jobTitles={jobs}
        managers={emps.map((e) => ({
          id: e.id,
          label: `${e.first_name} ${e.last_name}`.trim(),
          manager_id: e.manager_id,
        }))}
      />
      {can(session.caps, "departments.view") ? <ManagerScopePanel employeeId={result.value.id} departments={deps.filter((d) => d.is_active).map((d) => ({ id: d.id, name: d.name }))} /> : null}
      {can(session.caps, "employees.view") ? <CompatibilityReport kind="managers" /> : null}
    </div>
  );
}
