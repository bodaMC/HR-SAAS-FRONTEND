import "server-only";
/**
 * Phase 3.5 BFF plumbing for projects. The Sanctum token stays in the HttpOnly cookie. Only an allowlist of path shapes and methods is proxied, query keys are
 * whitelisted, responses are never cached, and failures become app-owned status-keyed bodies. Reads never carry employee rosters; Laravel decides visibility.
 */
import { NextResponse, type NextRequest } from "next/server";
import { handleMutation } from "@/lib/server/bff";
import { fetchEligibility } from "@/lib/server/api";
import { readSessionCookie } from "@/lib/server/session";

function json(body: unknown, status: number) {
  const res = NextResponse.json(body, { status });
  res.headers.set("Cache-Control", "no-store");
  return res;
}
const N = "[1-9]\\d{0,9}";
const re = (x: string) => new RegExp(`^${x}$`);
export const PROJECT_READS = [re(""), re(N), re(`${N}/(team|management|matrix|structure|history|eligible-employees)`), re("me"), re(`employee/${N}`), re(`employee/${N}/impact`)];
export const PROJECT_WRITES: Record<"POST" | "PUT" | "DELETE", RegExp[]> = {
  POST: [re(""), re(`${N}/(transitions/preview|transitions/confirm|removal/preview|removal/confirm|assignments|subprojects|phases|apply-template)`), re(`${N}/assignments/${N}/(end|correct|void|replace)`), re(`${N}/scopes/(subproject|phase)/${N}/transitions/(preview|confirm)`)],
  PUT: [re(N), re(`${N}/(subprojects|phases|assignments)/${N}`)],
  DELETE: [re(`${N}/(subprojects|phases)/${N}`)],
};
export const CONFIG_READS = [re("roles"), re("templates")];
export const CONFIG_WRITES: Record<"POST" | "PUT", RegExp[]> = { POST: [re("roles"), re("templates")], PUT: [re(`(roles|templates)/${N}`)] };
const CONFIG_MAP: Record<string, string> = { roles: "project-roles", templates: "project-phase-templates" };

export const PROJECT_FIELDS = [
  "name", "name_ar", "code", "client", "project_type", "location", "description", "notes", "start_date", "end_date", "status", "action", "version", "confirm", "reason", "children_decision",
  "restore_assignment_ids", "assignments", "ends_on", "template_id", "subproject_id", "phase_id", "sequence", "planned_start", "planned_end", "actual_start", "actual_end", "functional_class", "is_active", "items", "employee_id", "project_role_id", "scope_type", "starts_on", "effective_on", "notes", "reason", "restore_assignment_ids", "job_title_id", "department_id",
] as const;
const QUERY = ["q", "status", "page", "per_page", "show", "role_class", "department_id", "job_title_id", "subproject_id", "phase_id", "action", "scope_type", "date"];

const gone = () => json({ message: "not_found" }, 404);

function mapPath(prefix: "" | "config", segs: string[]): string {
  const p = segs.join("/");
  if (prefix === "" && p === "me") return "/me/projects";
  if (prefix === "" && segs[0] === "employee" && segs[1]) return segs[2] === "impact" ? `/employees/${segs[1]}/project-impact` : `/employees/${segs[1]}/projects`;
  if (prefix === "config") return `/${(CONFIG_MAP[segs[0]] ?? "x")}${segs[1] ? `/${segs[1]}` : ""}`;
  return `/projects${p ? `/${p}` : ""}`;
}

export async function projectRead(req: NextRequest, prefix: "" | "config", segs: string[]): Promise<NextResponse> {
  const p = segs.join("/");
  if (!(prefix === "config" ? CONFIG_READS : PROJECT_READS).some((r) => r.test(p))) return gone();
  const token = readSessionCookie(req);
  if (!token) return json({ message: "unauthenticated" }, 401);
  const qs = new URLSearchParams();
  for (const k of QUERY) {
    const v = req.nextUrl.searchParams.get(k);
    if (v !== null && v.length <= 100) qs.set(k, v);
  }
  const r = await fetchEligibility<unknown>(token, `${mapPath(prefix, segs)}${qs.toString() ? `?${qs}` : ""}`);
  if (r.status === null) return json({ message: "unavailable" }, 503);
  if (r.ok) return json(r.data, 200);
  if (r.status === 401) return json({ message: "session_expired" }, 401);
  if (r.status === 403) return json({ message: "forbidden" }, 403);
  if (r.status === 404) return json({ message: "not_found" }, 404);
  return json({ message: "unavailable" }, 503);
}

export async function projectWrite(req: NextRequest, method: "POST" | "PUT" | "DELETE", prefix: "" | "config", segs: string[]): Promise<NextResponse> {
  const p = segs.join("/");
  const table = (prefix === "config" ? CONFIG_WRITES : PROJECT_WRITES) as Record<string, RegExp[]>;
  if (!(table[method] ?? []).some((r) => r.test(p))) return gone();
  return handleMutation(req, method, mapPath(prefix, segs), PROJECT_FIELDS, { rbacCodes: true, envelope: true });
}
