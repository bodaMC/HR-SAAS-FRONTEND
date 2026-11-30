import type { NextRequest } from "next/server";
import { wpRead, wpWrite } from "@/lib/server/work-policies-bff";

type Ctx = { params: Promise<{ path: string[] }> };
export async function GET(req: NextRequest, ctx: Ctx) { return wpRead(req, (await ctx.params).path); }
export async function POST(req: NextRequest, ctx: Ctx) { return wpWrite(req, "POST", (await ctx.params).path); }
export async function PUT(req: NextRequest, ctx: Ctx) { return wpWrite(req, "PUT", (await ctx.params).path); }
