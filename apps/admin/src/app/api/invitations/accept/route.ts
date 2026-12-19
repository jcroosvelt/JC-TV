import { NextResponse } from "next/server";
import { z } from "zod";
import { acceptInvitation, AuthError } from "@/lib/auth";
import { assertSameOrigin, throttleIp, currentChurchId, handle, sessionCookie } from "@/lib/http";

const Body = z.object({ token: z.string().min(20).max(100), displayName: z.string().max(100).default(""), password: z.string().min(1).max(200) });

export const POST = handle(async (req) => {
  assertSameOrigin(req);
  throttleIp(req, "invitation", 10, 600_000);
  const p = Body.safeParse(await req.json().catch(() => null));
  if (!p.success) throw new AuthError(400, "Requête invalide.");
  const s = await acceptInvitation(await currentChurchId(), p.data.token, p.data.displayName, p.data.password);
  const res = NextResponse.json({ ok: true }, { status: 201 });
  res.headers.append("Set-Cookie", sessionCookie(s.token, s.expiresAt));
  return res;
});
