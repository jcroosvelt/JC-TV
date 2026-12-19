import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { handle, session } from "@/lib/http";
import { listMembers } from "@/lib/members";

export const GET = handle(async (req) => {
  const { s } = await session(req);
  return NextResponse.json(await listMembers(requirePermission(s, "members.manage"), new URL(req.url).searchParams.get("q") ?? ""));
});
