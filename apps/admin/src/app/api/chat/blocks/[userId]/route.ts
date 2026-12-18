import { NextResponse } from "next/server";
import { assertSameOrigin, handle, session } from "@/lib/http";
import { requirePermission, requireSession } from "@/lib/auth";
import { blockUser, unblockUser } from "@/lib/chat";

export async function POST(req: Request, ctx: { params: Promise<{ userId: string }> }) {
  const { userId } = await ctx.params;
  return handle(async (r) => { assertSameOrigin(r); return NextResponse.json(await blockUser(requireSession((await session(r)).s), userId)); })(req);
}
export async function DELETE(req: Request, ctx: { params: Promise<{ userId: string }> }) {
  const { userId } = await ctx.params;
  return handle(async (r) => { assertSameOrigin(r); return NextResponse.json(await unblockUser(requireSession((await session(r)).s), userId)); })(req);
}
