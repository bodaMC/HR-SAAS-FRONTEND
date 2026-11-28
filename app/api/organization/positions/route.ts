import type { NextRequest } from "next/server";
import { handleMutation } from "@/lib/server/bff";

const FIELDS = ["code", "title", "title_en", "title_ar", "department_id", "parent_id", "description", "display_order", "kind", "classification", "occupancy_type", "capacity", "reason"] as const;

export async function POST(req: NextRequest) {
  return handleMutation(req, "POST", "/organization/positions", FIELDS, { rbacCodes: true });
}
