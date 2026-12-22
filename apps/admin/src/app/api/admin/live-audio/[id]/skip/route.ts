import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";
import { skipTrack } from "@/lib/live-audio";

type Ctx = { params: Promise<{ id: string }> };
/** Passe au morceau suivant de la radio. */
export async function POST(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return handle(async (r) => {
    assertSameOrigin(r);
    return NextResponse.json(await skipTrack(requirePermission((await session(r)).s, "media.write"), id));
  })(req);
}
