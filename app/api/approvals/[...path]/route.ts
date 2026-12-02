import type { NextRequest } from "next/server";
import { apRead, apWrite } from "@/lib/server/approvals-bff";

type Ctx = { params: Promise<{ path: string[] }> };

export async function GET(req: NextRequest, ctx: Ctx) {
  return apRead(req, (await ctx.params).path);
}
export async function POST(req: NextRequest, ctx: Ctx) {
  return apWrite(req, "POST", (await ctx.params).path);
}
export async function PUT(req: NextRequest, ctx: Ctx) {
  return apWrite(req, "PUT", (await ctx.params).path);
}
