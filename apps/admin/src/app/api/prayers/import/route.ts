import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";
import { importLibraryPrayers } from "@/lib/prayers";

export const POST = handle(async (req) => {
  assertSameOrigin(req);
  return NextResponse.json(await importLibraryPrayers(requirePermission((await session(req)).s, "content.write"), await req.json().catch(() => null)), { status: 201 });
});
