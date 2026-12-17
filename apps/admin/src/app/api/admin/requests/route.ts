import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";

import { inbox } from "@/lib/requests";

export const GET = handle(async (req) => NextResponse.json(await inbox(requireSession((await session(req)).s)), { headers: { "cache-control": "no-store" } }));
