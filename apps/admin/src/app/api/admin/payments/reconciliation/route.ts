import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";

import { reconciliation } from "@/lib/payments";

export const GET = handle(async (req) => NextResponse.json(await reconciliation(requireSession((await session(req)).s), Object.fromEntries(new URL(req.url).searchParams))));
