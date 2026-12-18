import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";

import { listTransactions } from "@/lib/payments";

export const GET = handle(async (req) => NextResponse.json({ transactions: await listTransactions(requireSession((await session(req)).s), Object.fromEntries(new URL(req.url).searchParams)) }));
