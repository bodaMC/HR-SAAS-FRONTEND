import type { NextRequest } from "next/server";
import { projectRead, projectWrite } from "@/lib/server/projects-bff";

type Ctx = { params: Promise<{ path: string[] }> };
export async function GET(req: NextRequest, ctx: Ctx) { return projectRead(req, "", (await ctx.params).path); }
export async function POST(req: NextRequest, ctx: Ctx) { return projectWrite(req, "POST", "", (await ctx.params).path); }
export async function PUT(req: NextRequest, ctx: Ctx) { return projectWrite(req, "PUT", "", (await ctx.params).path); }
export async function DELETE(req: NextRequest, ctx: Ctx) { return projectWrite(req, "DELETE", "", (await ctx.params).path); }
