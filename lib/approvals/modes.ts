/**
 * Phase 4.1 remediation: the routing modes the settings screen offers and the steps each one writes.
 *
 * These mirror the backend's canonical definitions (App\Approval\ApprovalRoutingMode). The backend stays the
 * authority: it stores whatever steps are saved and reports the mode it recognises, so a drift here shows up as
 * "custom", never as a wrong approval.
 */
export const MODES = ["direct_manager_only", "direct_manager_project_manager", "project_manager_only", "custom"] as const;
export type RoutingMode = (typeof MODES)[number];
export type Classification = "administrative" | "project_based";

export interface ModeStep {
  source: string;
  conditions: string[];
  allow_alternative: boolean;
  position_id: number | null;
  employee_id: number | null;
}

const step = (source: string, condition: string, allow = true): ModeStep => ({ source, conditions: [condition], allow_alternative: allow, position_id: null, employee_id: null });

export function modeSteps(mode: RoutingMode, requestType: string): ModeStep[] | null {
  if (mode === "custom") return null;
  /* Project Manager Only is for request types the direct manager does not own; leave and permission always keep the direct manager. */
  if (mode === "project_manager_only" && (requestType === "leave" || requestType === "permission")) return null;
  const substitute = requestType === "leave" ? [step("substitute", "always", false)] : [];
  if (mode === "direct_manager_only") return [...substitute, step("direct_manager", "always")];
  if (mode === "direct_manager_project_manager") return [...substitute, step("direct_manager", "always"), step("project_manager", "has_project")];
  return [...substitute, step("project_manager", "has_project"), step("direct_manager", "no_project")];
}

export const classificationOfMode = (mode: RoutingMode): Classification | null =>
  mode === "direct_manager_only" ? "administrative" : mode === "custom" ? null : "project_based";

/** Administrative routing is a deliberate saved choice, never inferred from the steps (same rule as the backend). */
export const classifyFromSteps = (): Classification => "project_based";
