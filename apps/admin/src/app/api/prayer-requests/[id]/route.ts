import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";

import { deleteMyPrayerRequest, updatePrayerRequestStaff } from "@/lib/requests";

type Ctx = { params: Promise<{ id: string }> };
export async function PATCH(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return handle(async (r) => {
    assertSameOrigin(r);
    return NextResponse.json(await updatePrayerRequestStaff(requireSession((await session(r)).s), id, await r.json().catch(() => null)));
  })(req);
}
export async function DELETE(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return handle(async (r) => {
    if (!r.headers.get("authorization")) {
      const origin = r.headers.get("origin");
      if (origin && new URL(origin).host !== r.headers.get("host")) return NextResponse.json({ error: "Origine refusée." }, { status: 403 });
    }
    return NextResponse.json(await deleteMyPrayerRequest(requireSession((await session(r)).s), id));
  })(req);
}
