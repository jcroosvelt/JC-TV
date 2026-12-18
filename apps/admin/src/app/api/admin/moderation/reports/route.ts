import { NextResponse } from "next/server";
import { assertSameOrigin, handle, session } from "@/lib/http";
import { requirePermission, requireSession } from "@/lib/auth";
import { listReports } from "@/lib/chat";

export const GET = handle(async (req) => NextResponse.json(await listReports(requirePermission((await session(req)).s, "moderation.write")), { headers: { "cache-control": "no-store" } }));
