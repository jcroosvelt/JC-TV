import { NextResponse } from "next/server";
import { getDaily } from "@/lib/daily";
import { requireSession } from "@/lib/auth";
import { handle, session } from "@/lib/http";

export const GET = handle(async (req) => {
  const { s } = await session(req);
  const date = new URL(req.url).searchParams.get("date") ?? undefined;
  return NextResponse.json(await getDaily(requireSession(s), date));
});
