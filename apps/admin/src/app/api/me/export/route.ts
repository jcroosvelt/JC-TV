import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";

import { exportMyData } from "@/lib/profile";

export const GET = handle(async (req) => {
  const data = await exportMyData(requireSession((await session(req)).s));
  return new NextResponse(JSON.stringify(data, null, 2), { headers: { "content-type": "application/json; charset=utf-8", "content-disposition": 'attachment; filename="mes-donnees.json"', "cache-control": "no-store" } });
});
