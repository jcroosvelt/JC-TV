import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { handle, session } from "@/lib/http";

export const GET = handle(async (req) => {
  const { s } = await session(req);
  if (!s) requirePermission(null, "");
  return NextResponse.json({ user: { id: s!.userId, email: s!.email, displayName: s!.displayName }, role: s!.role, permissions: s!.permissions });
});
