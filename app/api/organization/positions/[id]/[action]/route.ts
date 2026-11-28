import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { handleMutation } from "@/lib/server/bff";
import { handleOrgRead, ID } from "@/lib/server/org-bff";

const ACTIONS: Record<string, readonly string[]> = {
  archive: ["reason"],
  restore: ["reason", "department_id"],
  delete: ["reason", "confirm", "resolutions", "children"],
  reparent: ["parent_id", "expected_parent_id", "reason"],
  assignments: ["employee_id", "type", "starts_on", "ends_on", "is_primary_placement", "reason"],
};

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string; action: string }> }) {
  const { id, action } = await ctx.params;
  const fields = Object.hasOwn(ACTIONS, action) ? ACTIONS[action] : null;
  if (!fields || !ID.test(id)) return NextResponse.json({ message: "not_found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  return handleMutation(req, "POST", `/organization/positions/${id}/${action}`, fields, { rbacCodes: true });
}
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string; action: string }> }) {
  const { id, action } = await ctx.params;
  if ((action !== "history" && action !== "removal-preview") || !ID.test(id)) return NextResponse.json({ message: "not_found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  return handleOrgRead(req, `/positions/${id}/${action}`);
}
