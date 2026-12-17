import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";

import { myRequests } from "@/lib/requests";

export const GET = handle(async (req) => NextResponse.json(await myRequests(requireSession((await session(req)).s)), { headers: { "cache-control": "no-store" } }));
