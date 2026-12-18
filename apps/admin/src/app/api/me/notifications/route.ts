import { NextResponse } from "next/server";
import { assertSameOrigin, handle, session } from "@/lib/http";
import { requirePermission, requireSession } from "@/lib/auth";
import { myInbox } from "@/lib/notifications";

export const GET = handle(async (req) => NextResponse.json(await myInbox(requireSession((await session(req)).s)), { headers: { "cache-control": "no-store" } }));
