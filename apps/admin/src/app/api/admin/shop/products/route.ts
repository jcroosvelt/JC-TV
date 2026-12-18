import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";

import { createProduct } from "@/lib/shop";

export const POST = handle(async (req) => {
  assertSameOrigin(req);
  return NextResponse.json(await createProduct(requireSession((await session(req)).s), await req.json().catch(() => null)), { status: 201 });
});
