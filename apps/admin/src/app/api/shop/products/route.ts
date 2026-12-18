import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";

import { listProducts } from "@/lib/shop";

export const GET = handle(async (req) => NextResponse.json({ products: await listProducts(requireSession((await session(req)).s), { all: new URL(req.url).searchParams.get("all") === "1" }) }));
