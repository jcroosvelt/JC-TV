import { NextResponse } from "next/server";
import { requirePermission, requireSession } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";
import { createLibraryPrayer, listLibraryPrayers } from "@/lib/prayers";

export const GET = handle(async (req) => NextResponse.json(await listLibraryPrayers(requireSession((await session(req)).s), { all: new URL(req.url).searchParams.get("all") === "1" })));
export const POST = handle(async (req) => {
  assertSameOrigin(req);
  return NextResponse.json(await createLibraryPrayer(requirePermission((await session(req)).s, "content.write"), await req.json().catch(() => null)), { status: 201 });
});
