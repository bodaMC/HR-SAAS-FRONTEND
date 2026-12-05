"use client";
/**
 * Phase 4.1.C types for requests, routes and the approval inbox.
 *
 * The shapes mirror the backend resources exactly (LeaveRequestResource, PermissionRequestResource,
 * ApprovalWorkflowStepResource, ApprovalRouteService::payload and ApprovalInboxController::items). Nothing here
 * decides authorization: the backend decides, and every `actions` flag is its answer, not a guess.
 */

export type RequestType = "leave" | "permission";
export type RouteType = RequestType | "executive_leave" | "overtime" | "business_mission" | "midday_departure";
export type Decision = "approved" | "rejected";

export interface EmployeeRef {
  id: number;
  uuid?: string;
  employee_number?: string | null;
  first_name?: string;
  last_name?: string;
  name?: string;
}

export interface WorkflowStep {
  id: number;
  step_order: number;
  role_type: string;
  status: string;
  approver_employee: EmployeeRef | null;
  actioned_by: { id: number; name: string } | null;
  actioned_at: string | null;
  comments: string | null;
  skipped_reason?: string | null;
}

export interface Workflow {
  id: number;
  can_reassign?: boolean;
  status: string;
  submitted_by_user_id: number | null;
  current_step_order: number;
  total_steps: number;
  steps: WorkflowStep[];
}

export interface LeaveRow {
  evidence_reference?:string|null;
  /* UAT-22: the reference itself is HR-only, so an approver is told that evidence exists instead. */
  has_evidence?:boolean|null;
  special_event_date?:string|null;
  policy_exceptions?: PolicyException[];
  actions?: { can_cancel: boolean; cancellation_requires_reason: boolean; balance_resolution_required: boolean };
  id: number;
  uuid: string;
  employee?: EmployeeRef | null;
  leave_type?: { id: number; name: string } | null;
  project?: { id: number; name: string; code?: string | null } | null;
  start_date: string;
  end_date: string;
  deducted_leave_days: number;
  reason: string | null;
  status: string;
  rejection_reason: string | null;
  is_late_submission?: boolean;
  final_actioned_at?: string | null;
  workflow?: Workflow | null;
  created_at: string;
}

export interface PermissionRow {
  policy_exceptions?: PolicyException[];
  actions?: { can_cancel: boolean; cancellation_requires_reason: boolean; balance_resolution_required: boolean };
  id: number;
  uuid: string;
  employee?: EmployeeRef | null;
  type: "normal" | "deduction" | "compensatory" | "overtime" | "mixed";
  duration_minutes?: number | null;
  settlement_components?: { source: string; minutes: number; charged_minutes: string; rate: string }[] | null;
  date: string;
  start_time: string;
  end_time: string;
  duration_hours: number;
  reason: string | null;
  status: string;
  rejection_reason: string | null;
  is_late_submission?: boolean;
  workflow?: Workflow | null;
  created_at: string;
}

export interface Page<T> {
  data: T[];
  meta?: { current_page: number; last_page: number; total: number };
}

export type PolicyException = { code: string; usage?: string; cap?: string; remaining?: string; requested?: string; previous_exceptions?: number; future_grants?: { from: string; amount: string | null }[]; projected_remaining?: string | null };
export type BalancePreview = { balance_policy_id: number; deducted_days: number; warnings: PolicyException[]; blocked: PolicyException[] };
export type PermissionPreview = { balance_policy_id: number; duration_minutes: number; components: {source:string; minutes:number; charged_minutes:string}[]; period_from:string; period_to:string; warnings:PolicyException[]; blocked:PolicyException[] };

export interface RouteStep {
  step_order: number;
  source: string;
  conditions: string[];
  allow_alternative: boolean;
  position: { id: number; title: string } | null;
  employee: { id: number; name: string; employee_number: string | null } | null;
}

export interface ExemptLeaveType { id: number; code: string | null; name: string }

export interface ApprovalRoute {
  id?: number;
  retired_at?: string | null;
  request_type: string;
  /** Phase 4.1 remediation: null is the company default; a department id is an override for that department. */
  department_id?: number | null;
  classification?: "administrative" | "project_based";
  mode?: string;
  source: string;
  reminders_enabled: boolean;
  reminder_after_hours: number;
  reminder_repeat_hours: number;
  updated_at: string | null;
  /** UAT-17: null means the tenant never saved a list, so the product default applies. */
  substitute_exempt_leave_type_ids?: number[] | null;
  substitute_exempt_leave_types_effective?: ExemptLeaveType[];
  steps: RouteStep[];
}

export interface RouteConfig {
  archived_routes?: ApprovalRoute[];
  can_manage: boolean;
  request_types: { type: string; live: boolean; configured: boolean }[];
  routes: ApprovalRoute[];
  sources: string[];
  conditions: string[];
  positions: { id: number; title: string; executive_leave_recording?: boolean }[];
  employees: { id: number; name: string; employee_number: string | null }[];
  modes?: string[];
  departments?: { id: number; name: string }[];
}

export interface ResolvedStep {
  step_order: number;
  source: string;
  conditions: string[];
  allow_alternative: boolean;
  status: string;
  issue: string | null;
  approver_employee_id: number | null;
  approver: { id: number; name: string; job_title?: string | null; department?: string | null; employee_number?: string | null } | null;
}

export interface RoutingPreview {
  request_type: string;
  configured: boolean;
  employee: { id: number; name: string; employee_number?: string | null } | null;
  steps: ResolvedStep[];
  removed: { step_order: number; reason?: string | null }[];
  issues: string[];
  substitute_required: boolean;
  /** Phase 4.1 correction: the projects this requester may name, and whether one is required. */
  projects?: { id: number; name: string }[];
  project_required?: boolean;
  project_approval_mandatory?: boolean;
  classification?: "administrative" | "project_based";
}

export interface Candidates {
  approvers: { id: number; name: string; employee_number?: string | null; job_title?: string | null }[];
  colleagues: { id: number; name: string; employee_number?: string | null }[];
}

export interface InboxRequest {
  evidence_reference?:string|null;
  /* UAT-22: the reference itself is HR-only, so an approver is told that evidence exists instead. */
  has_evidence?:boolean|null;
  special_event_date?:string|null;
  settlement_components?: PermissionRow["settlement_components"];
  policy_exceptions?: PolicyException[];
  type: RequestType;
  id: number;
  uuid: string;
  status: string;
  employee: { id: number; name: string; employee_number: string | null } | null;
  leave_type?: string | null;
  start_date?: string;
  end_date?: string;
  deducted_leave_days?: number;
  permission_type?: string;
  date?: string;
  start_time?: string;
  end_time?: string;
  duration_hours?: number;
  project?: string | null;
  reason: string | null;
  rejection_reason: string | null;
  created_at: string | null;
}

export interface InboxItem {
  step: {
    id: number;
    step_order: number;
    source: string;
    status: string;
    comments: string | null;
    actioned_at: string | null;
    actioned_by: { id: number; name: string } | null;
    approver: { id: number; name: string } | null;
    requires_resolution: boolean;
  };
  workflow: { id: number; status: string; current_step_order: number; total_steps: number; legacy: boolean };
  request: InboxRequest;
  actions: { can_decide: boolean; can_reassign: boolean; can_intervene: boolean; can_cancel: boolean };
}

export interface InboxPage {
  scope: string;
  data: InboxItem[];
  meta: { current_page: number; last_page: number; total: number };
}

export interface LeaveTypeRow {
  requires_attachment?: boolean;
  special_event_key?: string | null;
  requires_medical_certificate?: boolean;
  accounting_category?: string | null;
  effective_accounting_category?: string;
  id: number;
  name: string;
  code?: string;
  is_paid?: boolean;
  is_active?: boolean;
}

export interface NotificationRow {
  type: string;
  target?: string | null;
  data?: { request_id?: number; type?: string };
  id: number;
  title: string | null;
  message: string | null;
  is_read: boolean;
  created_at: string | null;
}

/** Where the request type of an inbox row lives in the route map. */
export const rowPath = (type: RequestType, id: number) => (type === "leave" ? `leave-requests/${id}` : `permission-requests/${id}`);

export const STEP_SOURCES = [
  "direct_manager", "department_manager", "project_manager", "acting_manager",
  "executive_position", "designated_approver", "hr", "substitute",
] as const;

export const CONDITIONS = [
  "always", "has_project", "no_project",
  "requester_is_project_manager", "requester_not_project_manager",
  "requester_is_department_manager", "requester_not_department_manager",
] as const;

export const REQUEST_STATUSES = ["pending", "approved", "rejected", "cancelled"] as const;

export const employeeName = (e: EmployeeRef | null | undefined): string => {
  if (!e) return "";
  if (typeof e.name === "string" && e.name !== "") return e.name;
  return [e.first_name, e.last_name].filter(Boolean).join(" ").trim();
};
