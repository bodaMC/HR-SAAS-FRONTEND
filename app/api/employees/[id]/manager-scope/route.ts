import type { NextRequest } from "next/server";
import { handleMutation } from "@/lib/server/bff";
import { handleEligibilityRead, ID } from "@/lib/server/org-bff";

const FIELDS = ["scope", "department_ids", "reason"] as const;

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!ID.test(id)) return handleEligibilityRead(req, "/employees/0/manager-scope" as `/employees/${number}/manager-scope`);
  return handleEligibilityRead(req, `/employees/${Number(id)}/manager-scope`);
}

export async function PUT(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return handleMutation(req, "PUT", `/employees/${ID.test(id) ? id : "__invalid__"}/manager-scope`, FIELDS, { scopeEnvelope: true });
}
