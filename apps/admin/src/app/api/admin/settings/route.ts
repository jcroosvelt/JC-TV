import { NextResponse } from "next/server";
import { updateSettings } from "@/lib/settings";
import { assertSameOrigin, handle, session } from "@/lib/http";
import { requirePermission } from "@/lib/auth";

export const PUT = handle(async (req) => {
  assertSameOrigin(req);
  const { s } = await session(req);
  const actor = requirePermission(s, "church.manage");
  return NextResponse.json(await updateSettings(actor, await req.json().catch(() => null)));
});
