import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";

import { createPaymentMethod } from "@/lib/shop";

export const POST = handle(async (req) => {
  assertSameOrigin(req);
  return NextResponse.json(await createPaymentMethod(requireSession((await session(req)).s), await req.json().catch(() => null)), { status: 201 });
});
