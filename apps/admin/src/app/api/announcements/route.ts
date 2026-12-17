import { NextResponse } from "next/server";
import { createAnnouncement, listAnnouncements } from "@/lib/announcements";
import { requirePermission, requireSession } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";

export const GET = handle(async (req) => {
  const { s } = await session(req);
  const actor = requireSession(s);
  return NextResponse.json(await listAnnouncements(actor, { all: new URL(req.url).searchParams.get("all") === "1" }));
});
export const POST = handle(async (req) => {
  assertSameOrigin(req);
  const { s } = await session(req);
  return NextResponse.json(await createAnnouncement(requirePermission(s, "content.write"), await req.json().catch(() => null)), { status: 201 });
});
