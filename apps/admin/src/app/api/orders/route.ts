import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";

import { createOrder, myOrders } from "@/lib/shop";

export const GET = handle(async (req) => NextResponse.json({ orders: await myOrders(requireSession((await session(req)).s)) }));
export const POST = handle(async (req) => {
  assertSameOrigin(req);
  return NextResponse.json(await createOrder(requireSession((await session(req)).s), await req.json().catch(() => null)), { status: 201 });
});
