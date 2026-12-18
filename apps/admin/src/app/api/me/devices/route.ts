import { NextResponse } from "next/server";
import { assertSameOrigin, handle, session } from "@/lib/http";
import { requirePermission, requireSession } from "@/lib/auth";
import { myDevices, registerDevice } from "@/lib/notifications";

export const GET = handle(async (req) => NextResponse.json(await myDevices(requireSession((await session(req)).s)), { headers: { "cache-control": "no-store" } }));
export const POST = handle(async (req) => {
  assertSameOrigin(req);
  return NextResponse.json(await registerDevice(requireSession((await session(req)).s), await req.json().catch(() => null)), { status: 201 });
});
