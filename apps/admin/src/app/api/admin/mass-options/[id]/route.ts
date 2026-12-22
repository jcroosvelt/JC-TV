import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";
import { deleteMassOption, updateMassOption } from "@/lib/mass-intentions";

type Ctx = { params: Promise<{ id: string }> };
export async function PATCH(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return handle(async (r) => { assertSameOrigin(r); return NextResponse.json(await updateMassOption(requireSession((await session(r)).s), id, await r.json().catch(() => null))); })(req);
}
export async function DELETE(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return handle(async (r) => { assertSameOrigin(r); await deleteMassOption(requireSession((await session(r)).s), id); return NextResponse.json({ ok: true }); })(req);
}
