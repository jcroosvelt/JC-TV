import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";
import { stopLiveAudio } from "@/lib/live-audio";

type Ctx = { params: Promise<{ id: string }> };
export async function POST(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return handle(async (r) => {
    assertSameOrigin(r);
    await stopLiveAudio(requirePermission((await session(r)).s, "media.write"), id);
    return NextResponse.json({ ok: true });
  })(req);
}
