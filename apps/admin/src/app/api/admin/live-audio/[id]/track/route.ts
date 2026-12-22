import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";
import { removeQueuedTrack } from "@/lib/live-audio";

type Ctx = { params: Promise<{ id: string }> };
/** Retire de la file d'attente un morceau pas encore à l'antenne : DELETE ?seq=N. */
export async function DELETE(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return handle(async (r) => {
    assertSameOrigin(r);
    return NextResponse.json(await removeQueuedTrack(requirePermission((await session(r)).s, "media.write"), id, Number(new URL(r.url).searchParams.get("seq"))));
  })(req);
}
