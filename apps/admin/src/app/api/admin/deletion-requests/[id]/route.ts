import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";

import { processDeletion } from "@/lib/profile";
import { AuthError } from "@/lib/auth";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return handle(async (r) => {
    assertSameOrigin(r);
    const body = (await r.json().catch(() => null)) as { decision?: string } | null;
    if (body?.decision !== "process" && body?.decision !== "reject") throw new AuthError(400, "Décision requise (process ou reject).");
    return NextResponse.json(await processDeletion(requireSession((await session(r)).s), id, body.decision));
  })(req);
}
