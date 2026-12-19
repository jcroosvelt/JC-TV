import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { handle, session } from "@/lib/http";
import { listRoles } from "@/lib/members";

export const GET = handle(async (req) => NextResponse.json(await listRoles(requirePermission((await session(req)).s, "members.manage"))));
