import type { NextRequest } from "next/server";
import { handleEligibilityRead } from "@/lib/server/org-bff";

export async function GET(req: NextRequest) {
  return handleEligibilityRead(req, "/job-titles/compatibility-report");
}
