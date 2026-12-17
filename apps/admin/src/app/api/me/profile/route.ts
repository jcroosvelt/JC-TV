import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";

import { getProfile, updateProfile } from "@/lib/profile";

export const GET = handle(async (req) => NextResponse.json(await getProfile(requireSession((await session(req)).s))));
export const PATCH = handle(async (req) => {
  assertSameOrigin(req);
  return NextResponse.json(await updateProfile(requireSession((await session(req)).s), await req.json().catch(() => null)));
});
