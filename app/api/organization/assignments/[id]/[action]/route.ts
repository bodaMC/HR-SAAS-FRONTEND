import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { handleMutation } from "@/lib/server/bff";
import { ID } from "@/lib/server/org-bff";

const ACTIONS: Record<string, readonly string[]> = { end: ["ends_on", "reason"], placement: ["reason"], void: ["reason", "confirm"], reinstate: ["ends_on", "reason", "confirm"],
  replace: ["employee_id", "mode", "effective_on", "is_primary_placement", "reason", "confirm"] };

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string; action: string }> }) {
  const { id, action } = await ctx.params;
  const fields = Object.hasOwn(ACTIONS, action) ? ACTIONS[action] : null;
  if (!fields || !ID.test(id)) return NextResponse.json({ message: "not_found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  return handleMutation(req, "POST", `/organization/assignments/${id}/${action}`, fields, { rbacCodes: true });
}
