import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";

import { listOrders } from "@/lib/shop";

export const GET = handle(async (req) => NextResponse.json({ orders: await listOrders(requireSession((await session(req)).s), { status: new URL(req.url).searchParams.get("status") ?? undefined }) }));
