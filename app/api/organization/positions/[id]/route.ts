import type { NextRequest } from "next/server";
import { handleMutation } from "@/lib/server/bff";
import { handleOrgRead, ID } from "@/lib/server/org-bff";

/* parent_id is deliberately NOT forwarded here: reporting lines change only through the reparent action. */
const FIELDS = ["code", "title", "title_en", "title_ar", "department_id", "description", "display_order", "kind", "classification", "occupancy_type", "capacity", "reason"] as const;

export async function PUT(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return handleMutation(req, "PUT", `/organization/positions/${ID.test(id) ? id : "__invalid__"}`, FIELDS, { rbacCodes: true });
}
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return handleOrgRead(req, `/positions/${ID.test(id) ? id : "__invalid__"}`);
}
