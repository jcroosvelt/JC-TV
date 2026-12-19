import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";
import { currentLiveAudio, startLiveAudio } from "@/lib/live-audio";

export const GET = handle(async (req) => NextResponse.json(await currentLiveAudio(requirePermission((await session(req)).s, "media.write")), { headers: { "cache-control": "no-store" } }));
export const POST = handle(async (req) => {
  assertSameOrigin(req);
  const a = requirePermission((await session(req)).s, "media.write");
  return NextResponse.json(await startLiveAudio(a, await req.json().catch(() => null), new URL(req.url).origin), { status: 201 });
});
