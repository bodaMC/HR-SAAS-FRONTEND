import type { NextRequest } from "next/server";
import { attendanceBff } from "@/lib/server/attendance-bff";

type Context = { params: Promise<{ path: string[] }> };

export async function GET(request: NextRequest, context: Context) {
  return attendanceBff(request, (await context.params).path);
}

export async function POST(request: NextRequest, context: Context) {
  return attendanceBff(request, (await context.params).path);
}
