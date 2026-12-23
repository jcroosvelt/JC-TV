import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";
import { removeQueuedTrack } from "@/lib/live-audio";

type Ctx = { params: Promise<{ id: string }> };
/** Retire un passage de la file : DELETE ?item=uuid ; &abort=1 (envoi annulé) retire aussi un morceau déjà commencé. */
export async function DELETE(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return handle(async (r) => {
    assertSameOrigin(r);
    return NextResponse.json(await removeQueuedTrack(requirePermission((await session(r)).s, "media.write"), id, new URL(r.url).searchParams.get("item") ?? "", new URL(r.url).searchParams.get("abort") === "1"));
  })(req);
}
