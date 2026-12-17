import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { handle, session } from "@/lib/http";

export const GET = handle(async (req) => {
  const { s } = await session(req);
  const a = requireSession(s);
  return NextResponse.json({ user: { id: a.userId, email: a.email, displayName: a.displayName }, role: a.role, permissions: a.permissions });
});
