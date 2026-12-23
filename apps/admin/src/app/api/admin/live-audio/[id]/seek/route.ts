import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";
import { seekTrack } from "@/lib/live-audio";

type Ctx = { params: Promise<{ id: string }> };
/** POST { positionMs } : se placer à cette position dans le morceau à l'antenne. */
export async function POST(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return handle(async (r) => {
    assertSameOrigin(r);
    return NextResponse.json(await seekTrack(requirePermission((await session(r)).s, "media.write"), id, await r.json().catch(() => null)));
  })(req);
}
