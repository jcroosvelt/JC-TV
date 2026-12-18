import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";

import { cancelMyOrder } from "@/lib/shop";

type Ctx = { params: Promise<{ id: string }> };
export async function POST(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return handle(async (r) => {
    assertSameOrigin(r);
    return NextResponse.json(await cancelMyOrder(requireSession((await session(r)).s), id));
  })(req);
}
