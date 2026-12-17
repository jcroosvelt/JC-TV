import { NextResponse } from "next/server";
import { listRegistrations } from "@/lib/events";
import { requirePermission } from "@/lib/auth";
import { handle, session } from "@/lib/http";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return handle(async (r) => {
    const { s } = await session(r);
    return NextResponse.json(await listRegistrations(requirePermission(s, "content.write"), id));
  })(req);
}
