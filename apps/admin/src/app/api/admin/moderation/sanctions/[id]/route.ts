import { NextResponse } from "next/server";
import { assertSameOrigin, handle, session } from "@/lib/http";
import { requirePermission, requireSession } from "@/lib/auth";
import { revokeSanction } from "@/lib/chat";

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return handle(async (r) => { assertSameOrigin(r); return NextResponse.json(await revokeSanction(requirePermission((await session(r)).s, "moderation.write"), id)); })(req);
}
