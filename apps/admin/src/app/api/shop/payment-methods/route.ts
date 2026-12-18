import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";

import { listPaymentMethods } from "@/lib/shop";

export const GET = handle(async (req) => NextResponse.json({ methods: await listPaymentMethods(requireSession((await session(req)).s), new URL(req.url).searchParams.get("all") === "1") }));
