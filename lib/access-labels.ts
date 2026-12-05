/**
 * Human-readable permission labels (Phase 3.2 FINAL-V2). The permission CODE
 * is the stable internal identifier and is never changed or translated; these
 * labels are display text only. An unknown code falls back to the code itself.
 */
type Loc = "en" | "ar";

const LABELS: Record<string, { en: string; ar: string }> = {
  "balances.policies.view": { en: "View balance policies", ar: "عرض سياسات الأرصدة" },
  "balances.policies.manage": { en: "Manage balance policies", ar: "إدارة سياسات الأرصدة" },
  "balances.view": { en: "View employee balances", ar: "عرض أرصدة الموظفين" },
  "balances.manage": { en: "Manage employee balances", ar: "إدارة أرصدة الموظفين" },
  "balances.awards.manage": { en: "Manage balance awards and deductions", ar: "إدارة مكافآت وخصومات الأرصدة" },
  "balances.import.manage": { en: "Import employee balances", ar: "استيراد أرصدة الموظفين" },
  "requests.view": { en: "View requests", ar: "عرض الطلبات" },
  "requests.approve_assigned": { en: "Decide assigned requests", ar: "البت في الطلبات المسندة" },
  "requests.resolve": { en: "Resolve request issues", ar: "معالجة مشكلات الطلبات" },
  "requests.reroute": { en: "Reroute requests", ar: "إعادة توجيه الطلبات" },
  "requests.intervene": { en: "Intervene in request approvals", ar: "التدخل في موافقات الطلبات" },
  "requests.correct": { en: "Correct requests", ar: "تصحيح الطلبات" },
  "requests.submit_on_behalf": { en: "Submit requests on behalf of employees", ar: "تقديم الطلبات نيابة عن الموظفين" },
  "requests.substitute_cross_department": { en: "Choose substitutes from other departments", ar: "اختيار بدلاء من أقسام أخرى" },
  "requests.correct_leave_retrospective": { en: "Correct leave retrospectively", ar: "تصحيح الإجازات بأثر رجعي" },
  "approval_routes.view": { en: "View approval routes", ar: "عرض مسارات الموافقة" },
  "approval_routes.manage": { en: "Manage approval routes", ar: "إدارة مسارات الموافقة" },
  "approval_workflows.manage": { en: "Manage approval workflows", ar: "إدارة إجراءات الموافقة" },
  "leave_types.manage": { en: "Manage leave types", ar: "إدارة أنواع الإجازات" },
  "audit_logs.view_operational": { en: "View operational audit logs", ar: "عرض سجلات التدقيق التشغيلية" },
  "accounts.view": { en: "View accounts", ar: "عرض الحسابات" },
  "accounts.create": { en: "Create accounts", ar: "إنشاء الحسابات" },
  "accounts.link": { en: "Link employee accounts", ar: "ربط حسابات الموظفين" },
  "accounts.activate": { en: "Activate accounts", ar: "تفعيل الحسابات" },
  "accounts.deactivate": { en: "Deactivate accounts", ar: "إيقاف الحسابات" },
  "accounts.reset_password": { en: "Reset account passwords", ar: "إعادة تعيين كلمات مرور الحسابات" },
  "organization.positions.manage": { en: "Manage positions", ar: "إدارة المناصب" },
  "organization.assignments.manage": { en: "Manage organizational assignments", ar: "إدارة التعيينات التنظيمية" },
  "organization.reporting.manage": { en: "Manage reporting relationships", ar: "إدارة علاقات التبعية الإدارية" },
  "organization.history.view": { en: "View organizational history", ar: "عرض سجل الهيكل التنظيمي" },
  "projects.view.any": { en: "View all projects", ar: "عرض جميع المشروعات" },
  "projects.view.managed": { en: "View managed projects", ar: "عرض المشروعات المُدارة" },
  "projects.view.department": { en: "View department projects", ar: "عرض مشروعات القسم" },
  "projects.history.view.any": { en: "View all project history", ar: "عرض سجل جميع المشروعات" },
  "projects.history.view.managed": { en: "View managed project history", ar: "عرض سجل المشروعات المُدارة" },
  "projects.create": { en: "Create projects", ar: "إنشاء المشروعات" },
  "projects.edit.any": { en: "Edit all projects", ar: "تعديل جميع المشروعات" },
  "projects.edit.managed": { en: "Edit managed projects", ar: "تعديل المشروعات المُدارة" },
  "projects.status.any": { en: "Change any project status", ar: "تغيير حالة جميع المشروعات" },
  "projects.status.managed": { en: "Change managed project status", ar: "تغيير حالة المشروعات المُدارة" },
  "projects.archive": { en: "Archive projects", ar: "أرشفة المشروعات" },
  "projects.delete": { en: "Delete projects", ar: "حذف المشروعات" },
  "projects.managers.manage.any": { en: "Manage project managers company-wide", ar: "إدارة مديري المشروعات على مستوى الشركة" },
  "projects.managers.manage.managed": { en: "Assign managers on managed projects", ar: "تعيين المديرين في المشروعات المُدارة" },
  "projects.members.manage.any": { en: "Manage project members company-wide", ar: "إدارة أعضاء المشروعات على مستوى الشركة" },
  "projects.members.manage.managed": { en: "Manage members on managed projects", ar: "إدارة أعضاء المشروعات المُدارة" },
  "projects.members.manage.department": { en: "Manage members on department projects", ar: "إدارة أعضاء مشروعات القسم" },
  "projects.structure.manage.any": { en: "Manage structure of all projects", ar: "إدارة هيكل جميع المشروعات" },
  "projects.structure.manage.managed": { en: "Manage structure of managed projects", ar: "إدارة هيكل المشروعات المُدارة" },
  "projects.roles.configure": { en: "Configure project roles", ar: "إعداد أدوار المشروعات" },
  "projects.templates.configure": { en: "Configure project templates", ar: "إعداد قوالب المشروعات" },
  "employees.view": { en: "View employees", ar: "عرض الموظفين" },
  "employees.create": { en: "Create employees", ar: "إنشاء موظفين" },
  "employees.update": { en: "Edit employees", ar: "تعديل الموظفين" },
  "employees.delete": { en: "Delete employees", ar: "حذف الموظفين" },
  "employees.view_personal_data": { en: "View employee personal data", ar: "عرض البيانات الشخصية للموظفين" },
  "departments.view": { en: "View departments", ar: "عرض الأقسام" },
  "departments.create": { en: "Create departments", ar: "إنشاء أقسام" },
  "departments.update": { en: "Edit departments", ar: "تعديل الأقسام" },
  "departments.delete": { en: "Delete departments", ar: "حذف الأقسام" },
  "job_titles.view": { en: "View job titles", ar: "عرض المسميات الوظيفية" },
  "job_titles.create": { en: "Create job titles", ar: "إنشاء مسميات وظيفية" },
  "job_titles.update": { en: "Edit job titles", ar: "تعديل المسميات الوظيفية" },
  "job_titles.delete": { en: "Delete job titles", ar: "حذف المسميات الوظيفية" },
  "roles.view": { en: "View roles", ar: "عرض الأدوار" },
  "roles.create": { en: "Create roles", ar: "إنشاء أدوار" },
  "roles.update": { en: "Edit roles", ar: "تعديل الأدوار" },
  "roles.delete": { en: "Delete roles", ar: "حذف الأدوار" },
  "roles.assign": { en: "Assign roles to accounts", ar: "تعيين الأدوار للحسابات" },
  "permissions.view": { en: "View permissions", ar: "عرض الصلاحيات" },
  "permissions.manage": { en: "Change role permissions", ar: "تغيير صلاحيات الأدوار" },
  "audit_logs.view": { en: "View audit logs", ar: "عرض سجلات التدقيق" },
  "company_settings.manage": { en: "Manage company settings", ar: "إدارة إعدادات الشركة" },
  "work_policies.view": { en: "View work policies", ar: "عرض سياسات العمل" },
  "work_policies.manage": { en: "Manage work policies", ar: "إدارة سياسات العمل" },
  "work_policies.assignments.manage": { en: "Manage work schedule assignments and payment basis", ar: "إدارة تعيينات جداول العمل وأساس الدفع" },
  "work_policies.overtime_multiplier.view": { en: "View employee overtime multipliers", ar: "عرض معامل العمل الإضافي للموظفين" },
  "work_policies.overtime_multiplier.manage": { en: "Manage employee overtime multipliers", ar: "إدارة معامل العمل الإضافي للموظفين" },
  "work_schedules.manage": { en: "Manage work schedules and holidays", ar: "إدارة جداول العمل والعطلات" },
};

export function permissionLabel(code: string, locale: string): string {
  const l = LABELS[code];
  if (!l) return code;
  return (locale as Loc) === "ar" ? l.ar : l.en;
}

/** Dictionary key for a count using the active locale's plural rules, e.g. pluralKey("ar","access.roles.usersCount",2) -> access.roles.usersCountTwo. */
export function pluralKey(locale: string, base: string, count: number): string {
  const cat = new Intl.PluralRules(locale).select(count);
  return `${base}${cat.charAt(0).toUpperCase()}${cat.slice(1)}`;
}
