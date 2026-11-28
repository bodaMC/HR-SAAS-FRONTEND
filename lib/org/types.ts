/** Phase 3.4 organization types (privacy-safe read model: no national id, phone, birth date, email, salary, account state or roles). */
export interface OrgDepartmentRef { id: number; name: string }
export interface OrgPerson {
  id: number;
  name: string;
  job_title: string | null;
  department: OrgDepartmentRef | null;
  has_picture: boolean;
  picture_version: number | null;
  position_count?: number;
  placement_position_id?: number | null;
}
export interface OrgNode {
  id: number;
  code: string;
  title: string;
  title_en: string | null;
  title_ar: string | null;
  kind: "position" | "body";
  classification: string | null;
  status: "active" | "archived" | "removed";
  department_id: number | null;
  parent_id: number | null;
  display_order: number;
  vacant: boolean;
  occupancy_type?: "single" | "multiple";
  capacity?: number | null;
  headcount?: number;
  primary_ids?: number[];
  primary_id: number | null;
  acting_id: number | null;
  deputy_ids: number[];
  effective_holder_id: number | null;
  available_from?: string | null;
}
export interface OrgChart {
  company: { name: string };
  generated_on: string;
  positions: OrgNode[];
  people: Record<string, OrgPerson>;
  departments: { id: number; name: string; member_count: number }[];
  can_manage: boolean;
  unassigned_count?: number;
  unassigned_groups?: OrgUnassignedGroup[];
  deleted_departments?: { id: number; name: string }[];
}
export interface OrgUnassignedGroup { department_id: number | null; name: string | null; count: number; truncated: boolean; people: OrgPerson[] }
export interface OrgResponsibility {
  assignment_id: number;
  type: "primary" | "acting" | "deputy";
  starts_on: string;
  ends_on: string | null;
  is_primary_placement: boolean;
  scheduled: boolean;
  position: { id: number; code: string; title: string; title_en: string | null; title_ar: string | null; status: string };
  reports_to: { position_id: number; title: string; title_en: string | null; title_ar: string | null; holder: string | null } | null;
}
export interface OrgAssignmentRow {
  id: number;
  type: "primary" | "acting" | "deputy";
  status: string;
  starts_on: string;
  ends_on: string | null;
  is_primary_placement: boolean;
  reason: string | null;
  end_cause: string | null;
  end_reason: string | null;
  voided_at?: string | null;
  correction_id?: string | null;
  replaces_assignment_id?: number | null;
  scheduled: boolean;
  employee: { id: number; name: string; terminated: boolean } | null;
  position: { id: number; code: string; title: string } | null;
}
export interface OrgPositionRow {
  id: number;
  code: string;
  title: string;
  title_en: string | null;
  title_ar: string | null;
  description: string | null;
  kind: "position" | "body";
  classification: string | null;
  status: "active" | "archived" | "removed";
  display_order: number;
  department: { id: number; name: string | null } | null;
  parent: { id: number; code: string; title: string } | null;
  vacant: boolean;
  occupancy_type?: "single" | "multiple";
  capacity?: number | null;
  headcount?: number;
  primaries?: OrgPerson[];
  primary: OrgPerson | null;
  acting: OrgPerson | null;
  deputies: OrgPerson[];
}

export function positionLabel(p: { title: string; title_en?: string | null; title_ar?: string | null }, locale: string): string {
  return (locale === "ar" ? p.title_ar : p.title_en) || p.title;
}

function rec(v: unknown): v is Record<string, unknown> { return typeof v === "object" && v !== null && !Array.isArray(v); }
const isId = (v: unknown) => typeof v === "number" && Number.isInteger(v) && v > 0;
const nId = (v: unknown) => v === null || isId(v);
const nStr = (v: unknown) => v === null || typeof v === "string";

/** Fail-closed shape check: a malformed chart never reaches the render tree. */
export function parseChart(raw: unknown): OrgChart | null {
  const d = rec(raw) ? raw.data : null;
  if (!rec(d) || !Array.isArray(d.positions) || !rec(d.people) || !Array.isArray(d.departments) || !rec(d.company) || typeof d.company.name !== "string") return null;
  for (const p of d.positions) {
    if (!rec(p) || !isId(p.id) || typeof p.code !== "string" || typeof p.title !== "string" || !nId(p.parent_id) || !nId(p.primary_id) || !nId(p.acting_id)
      || !nId(p.department_id) || !nId(p.effective_holder_id) || !Array.isArray(p.deputy_ids) || typeof p.vacant !== "boolean" || (p.kind !== "position" && p.kind !== "body")
      || (p.status !== "active" && p.status !== "archived")) return null;
  }
  for (const k of Object.keys(d.people)) {
    const e = (d.people as Record<string, unknown>)[k];
    if (!rec(e) || !isId(e.id) || typeof e.name !== "string" || !nStr(e.job_title)) return null;
  }
  if (d.unassigned_groups !== undefined) {
    if (!Array.isArray(d.unassigned_groups)) return null;
    for (const g of d.unassigned_groups) {
      if (!rec(g) || !nId(g.department_id) || !nStr(g.name) || typeof g.count !== "number" || typeof g.truncated !== "boolean" || !Array.isArray(g.people)) return null;
      if (!g.people.every((x) => rec(x) && isId(x.id) && typeof x.name === "string" && nStr(x.job_title))) return null;
    }
  }
  return d as unknown as OrgChart;
}

export function parseList<T>(raw: unknown, check: (v: Record<string, unknown>) => boolean): { data: T[]; meta: { total: number; last_page: number; current_page: number } } | null {
  if (!rec(raw) || !Array.isArray(raw.data)) return null;
  if (!raw.data.every((x) => rec(x) && check(x))) return null;
  const m = rec(raw.meta) ? raw.meta : {};
  return { data: raw.data as T[], meta: { total: Number(m.total ?? raw.data.length), last_page: Number(m.last_page ?? 1), current_page: Number(m.current_page ?? 1) } };
}
export const validPositionRow = (v: Record<string, unknown>) => isId(v.id) && typeof v.code === "string" && typeof v.title === "string" && typeof v.vacant === "boolean" && Array.isArray(v.deputies);
export const validPerson = (v: Record<string, unknown>) => isId(v.id) && typeof v.name === "string";

export function parseResponsibilities(raw: unknown): OrgResponsibility[] | null {
  const d = rec(raw) ? raw.data : null;
  if (!rec(d) || !Array.isArray(d.responsibilities)) return null;
  return d.responsibilities.every((r) => rec(r) && isId(r.assignment_id) && rec(r.position) && typeof r.position.title === "string") ? (d.responsibilities as OrgResponsibility[]) : null;
}
