import { NextResponse } from "next/server";
import { updateAnnouncement } from "@/lib/announcements";
import { requirePermission } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return handle(async (r) => {
    assertSameOrigin(r);
    const { s } = await session(r);
    return NextResponse.json(await updateAnnouncement(requirePermission(s, "content.write"), id, await r.json().catch(() => null)));
  })(req);
}
