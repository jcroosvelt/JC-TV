import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { handle, session } from "@/lib/http";
import { staffListPrayerComments } from "@/lib/requests";

type Ctx = { params: Promise<{ id: string }> };
export async function GET(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return handle(async (r) => NextResponse.json(await staffListPrayerComments(requireSession((await session(r)).s), id), { headers: { "cache-control": "no-store" } }))(req);
}
