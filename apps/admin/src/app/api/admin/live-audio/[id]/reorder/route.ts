import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";
import { reorderQueue } from "@/lib/live-audio";

type Ctx = { params: Promise<{ id: string }> };
/** POST { order: [numéros des morceaux en attente, dans le nouvel ordre] }. */
export async function POST(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return handle(async (r) => {
    assertSameOrigin(r);
    return NextResponse.json(await reorderQueue(requirePermission((await session(r)).s, "media.write"), id, await r.json().catch(() => null)));
  })(req);
}
