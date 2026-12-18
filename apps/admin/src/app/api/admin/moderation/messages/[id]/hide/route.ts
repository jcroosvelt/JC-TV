import { NextResponse } from "next/server";
import { assertSameOrigin, handle, session } from "@/lib/http";
import { requirePermission, requireSession } from "@/lib/auth";
import { hideMessage } from "@/lib/chat";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return handle(async (r) => { assertSameOrigin(r); return NextResponse.json(await hideMessage(requirePermission((await session(r)).s, "moderation.write"), id)); })(req);
}
