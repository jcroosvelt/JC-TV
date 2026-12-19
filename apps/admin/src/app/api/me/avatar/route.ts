import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";
import { setAvatar } from "@/lib/profile";

export const PUT = handle(async (req) => {
  assertSameOrigin(req);
  return NextResponse.json(await setAvatar(requireSession((await session(req)).s), await req.json().catch(() => null)));
});
export const DELETE = handle(async (req) => {
  assertSameOrigin(req);
  return NextResponse.json(await setAvatar(requireSession((await session(req)).s), { image: null }));
});
