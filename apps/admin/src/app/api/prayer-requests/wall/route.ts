import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";

import { publicPrayerWall } from "@/lib/requests";

export const GET = handle(async (req) => NextResponse.json(await publicPrayerWall(requireSession((await session(req)).s))));
