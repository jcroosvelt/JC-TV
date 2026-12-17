import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";

import { changePassword } from "@/lib/profile";

export const POST = handle(async (req) => {
  assertSameOrigin(req);
  return NextResponse.json(await changePassword(requireSession((await session(req)).s), await req.json().catch(() => null)));
});
