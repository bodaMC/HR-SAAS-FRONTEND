import type { NextRequest } from "next/server";
import { projectRead, projectWrite } from "@/lib/server/projects-bff";

export async function GET(req: NextRequest) { return projectRead(req, "", []); }
export async function POST(req: NextRequest) { return projectWrite(req, "POST", "", []); }
