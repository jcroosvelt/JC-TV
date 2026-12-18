import { NextResponse } from "next/server";
import { assertSameOrigin, handle, session } from "@/lib/http";
import { requirePermission, requireSession } from "@/lib/auth";
import { listMessages, postMessage } from "@/lib/chat";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return handle(async (r) => NextResponse.json(await listMessages(requireSession((await session(r)).s), id, new URL(r.url).searchParams.get("after")), { headers: { "cache-control": "no-store" } }))(req);
}
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return handle(async (r) => {
    assertSameOrigin(r);
    return NextResponse.json(await postMessage(requireSession((await session(r)).s), id, await r.json().catch(() => null)), { status: 201 });
  })(req);
}
