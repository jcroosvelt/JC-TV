import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";
import { updateMember } from "@/lib/members";

type Ctx = { params: Promise<{ id: string }> };
export async function PATCH(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return handle(async (r) => {
    assertSameOrigin(r);
    return NextResponse.json(await updateMember(requirePermission((await session(r)).s, "members.manage"), id, await r.json().catch(() => null)));
  })(req);
}
