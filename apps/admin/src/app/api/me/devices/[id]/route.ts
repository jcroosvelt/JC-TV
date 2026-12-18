import { NextResponse } from "next/server";
import { assertSameOrigin, handle, session } from "@/lib/http";
import { requirePermission, requireSession } from "@/lib/auth";
import { removeDevice } from "@/lib/notifications";

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return handle(async (r) => {
    assertSameOrigin(r);
    return NextResponse.json(await removeDevice(requireSession((await session(r)).s), id));
  })(req);
}
