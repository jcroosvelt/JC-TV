import { NextResponse } from "next/server";
import { assertSameOrigin, handle, session } from "@/lib/http";
import { requirePermission } from "@/lib/auth";
import { getAutoNotifications, setAutoNotifications } from "@/lib/auto-notify";

export const GET = handle(async (req) => NextResponse.json(await getAutoNotifications(requirePermission((await session(req)).s, "content.write"))));
export const PUT = handle(async (req) => {
  assertSameOrigin(req);
  return NextResponse.json(await setAutoNotifications(requirePermission((await session(req)).s, "content.write"), await req.json().catch(() => null)));
});
