import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";

import { listSessions } from "@/lib/profile";

export const GET = handle(async (req) => NextResponse.json(await listSessions(requireSession((await session(req)).s))));
