import { NextResponse } from "next/server";
import { logout } from "@/lib/auth";
import { assertSameOrigin, currentChurchId, handle, tokenFrom, COOKIE } from "@/lib/http";

export const POST = handle(async (req) => {
  assertSameOrigin(req);
  const t = tokenFrom(req);
  if (t) await logout(await currentChurchId(), t);
  const res = NextResponse.json({ ok: true });
  res.headers.append("Set-Cookie", `${COOKIE}=; Path=/; HttpOnly; Max-Age=0`);
  return res;
});
