import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";
import { updateMassIntention } from "@/lib/mass-intentions";

type Ctx = { params: Promise<{ id: string }> };
export async function PATCH(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return handle(async (r) => { assertSameOrigin(r); return NextResponse.json(await updateMassIntention(requireSession((await session(r)).s), id, await r.json().catch(() => null))); })(req);
}
