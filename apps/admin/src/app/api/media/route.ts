import { NextResponse } from "next/server";
import { createMedia, listMedia } from "@/lib/media";
import { requirePermission, requireSession } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";

export const GET = handle(async (req) => {
  const { s } = await session(req);
  const q = new URL(req.url).searchParams;
  return NextResponse.json(await listMedia(requireSession(s), { all: q.get("all") === "1", kind: q.get("kind") ?? undefined }));
});
export const POST = handle(async (req) => {
  assertSameOrigin(req);
  const { s } = await session(req);
  return NextResponse.json(await createMedia(requirePermission(s, "media.write"), await req.json().catch(() => null)), { status: 201 });
});
