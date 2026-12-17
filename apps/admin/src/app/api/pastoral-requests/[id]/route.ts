import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";

import { updatePastoralRequestStaff } from "@/lib/requests";

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return handle(async (r) => {
    assertSameOrigin(r);
    return NextResponse.json(await updatePastoralRequestStaff(requireSession((await session(r)).s), id, await r.json().catch(() => null)));
  })(req);
}
