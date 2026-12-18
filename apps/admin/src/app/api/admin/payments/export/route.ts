import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";

import { transactionsCsv } from "@/lib/payments";

export const GET = handle(async (req) => {
  const csv = await transactionsCsv(requireSession((await session(req)).s), Object.fromEntries(new URL(req.url).searchParams));
  return new NextResponse(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="transactions.csv"', "cache-control": "no-store" } });
});
