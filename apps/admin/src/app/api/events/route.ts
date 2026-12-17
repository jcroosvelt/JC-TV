import { NextResponse } from "next/server";
import { createEvent, listEvents } from "@/lib/events";
import { requirePermission, requireSession } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";

export const GET = handle(async (req) => {
  const { s } = await session(req);
  return NextResponse.json(await listEvents(requireSession(s), { all: new URL(req.url).searchParams.get("all") === "1" }));
});
export const POST = handle(async (req) => {
  assertSameOrigin(req);
  const { s } = await session(req);
  return NextResponse.json(await createEvent(requirePermission(s, "content.write"), await req.json().catch(() => null)), { status: 201 });
});
