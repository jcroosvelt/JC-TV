import { NextResponse } from "next/server";
import { listDaily } from "@/lib/daily";
import { requirePermission } from "@/lib/auth";
import { handle, session } from "@/lib/http";

export const GET = handle(async (req) => {
  const { s } = await session(req);
  const q = new URL(req.url).searchParams;
  return NextResponse.json(await listDaily(requirePermission(s, "content.write"), q.get("from") ?? "", q.get("to") ?? ""));
});
