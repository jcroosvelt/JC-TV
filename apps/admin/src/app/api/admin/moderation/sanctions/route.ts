import { NextResponse } from "next/server";
import { assertSameOrigin, handle, session } from "@/lib/http";
import { requirePermission, requireSession } from "@/lib/auth";
import { createSanction, listSanctions } from "@/lib/chat";

export const GET = handle(async (req) => NextResponse.json(await listSanctions(requirePermission((await session(req)).s, "moderation.write"))));
export const POST = handle(async (req) => {
  assertSameOrigin(req);
  return NextResponse.json(await createSanction(requirePermission((await session(req)).s, "moderation.write"), await req.json().catch(() => null)), { status: 201 });
});
