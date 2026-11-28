import type { NextRequest } from "next/server";
import { handleOrgRead, ID } from "@/lib/server/org-bff";

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return handleOrgRead(req, `/people/${ID.test(id) ? id : "__invalid__"}`);
}
