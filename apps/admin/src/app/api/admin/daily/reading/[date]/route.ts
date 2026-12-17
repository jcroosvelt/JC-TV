import { NextResponse } from "next/server";
import { upsertReading } from "@/lib/daily";
import { requirePermission } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";

export async function PUT(req: Request, ctx: { params: Promise<{ date: string }> }) {
  const { date } = await ctx.params;
  return handle(async (r) => {
    assertSameOrigin(r);
    const { s } = await session(r);
    return NextResponse.json(await upsertReading(requirePermission(s, "content.write"), date, await r.json().catch(() => null)));
  })(req);
}
