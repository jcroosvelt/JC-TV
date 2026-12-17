import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";

import { createPrayerRequest } from "@/lib/requests";

export const POST = handle(async (req) => {
  assertSameOrigin(req);
  return NextResponse.json(await createPrayerRequest(requireSession((await session(req)).s), await req.json().catch(() => null)), { status: 201 });
});
