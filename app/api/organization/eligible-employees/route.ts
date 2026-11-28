import type { NextRequest } from "next/server";
import { handleOrgRead } from "@/lib/server/org-bff";

export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get("q") ?? "").slice(0, 100);
  return handleOrgRead(req, `/eligible-employees${q ? `?q=${encodeURIComponent(q)}` : ""}`);
}
