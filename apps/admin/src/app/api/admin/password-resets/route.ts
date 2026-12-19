import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { handle, session } from "@/lib/http";
import { listResetRequests } from "@/lib/password-reset";

export const GET = handle(async (req) => NextResponse.json(await listResetRequests(requirePermission((await session(req)).s, "members.manage"))));
