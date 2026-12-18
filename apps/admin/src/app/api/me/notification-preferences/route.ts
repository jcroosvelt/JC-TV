import { NextResponse } from "next/server";
import { assertSameOrigin, handle, session } from "@/lib/http";
import { requirePermission, requireSession } from "@/lib/auth";
import { getPreferences, setPreferences } from "@/lib/notifications";

export const GET = handle(async (req) => NextResponse.json(await getPreferences(requireSession((await session(req)).s)), { headers: { "cache-control": "no-store" } }));
export const PUT = handle(async (req) => {
  assertSameOrigin(req);
  return NextResponse.json(await setPreferences(requireSession((await session(req)).s), await req.json().catch(() => null)));
});
