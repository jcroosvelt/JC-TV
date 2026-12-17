import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";

import { listDeletionRequests } from "@/lib/profile";

export const GET = handle(async (req) => NextResponse.json(await listDeletionRequests(requireSession((await session(req)).s))));
