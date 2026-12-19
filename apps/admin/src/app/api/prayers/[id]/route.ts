import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";
import { deleteLibraryPrayer, updateLibraryPrayer } from "@/lib/prayers";

type Ctx = { params: Promise<{ id: string }> };
export async function PATCH(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return handle(async (r) => {
    assertSameOrigin(r);
    return NextResponse.json(await updateLibraryPrayer(requirePermission((await session(r)).s, "content.write"), id, await r.json().catch(() => null)));
  })(req);
}
export async function DELETE(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return handle(async (r) => {
    assertSameOrigin(r);
    return NextResponse.json(await deleteLibraryPrayer(requirePermission((await session(r)).s, "content.write"), id));
  })(req);
}
