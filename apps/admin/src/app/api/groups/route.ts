import { NextResponse } from "next/server";
import { createGroup, listGroups } from "@/lib/groups";
import { requirePermission, requireSession } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";

export const GET = handle(async (req) => {
  const { s } = await session(req);
  return NextResponse.json(await listGroups(requireSession(s), { all: new URL(req.url).searchParams.get("all") === "1" }));
});
export const POST = handle(async (req) => {
  assertSameOrigin(req);
  const { s } = await session(req);
  return NextResponse.json(await createGroup(requirePermission(s, "content.write"), await req.json().catch(() => null)), { status: 201 });
});
