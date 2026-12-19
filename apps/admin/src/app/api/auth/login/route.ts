import { NextResponse } from "next/server";
import { z } from "zod";
import { login, AuthError } from "@/lib/auth";
import { assertSameOrigin, throttleIp, currentChurchId, handle, sessionCookie } from "@/lib/http";

const Body = z.object({ email: z.string().email().max(254), password: z.string().min(1).max(200), client: z.enum(["web", "mobile"]).default("web") });

export const POST = handle(async (req) => {
  assertSameOrigin(req);
  throttleIp(req, "login", 30, 60000);
  const p = Body.safeParse(await req.json().catch(() => null));
  if (!p.success) throw new AuthError(400, "Requête invalide.");
  const s = await login(await currentChurchId(), p.data.email, p.data.password, p.data.client);
  const res = NextResponse.json(p.data.client === "mobile" ? { token: s.token, expiresAt: s.expiresAt } : { ok: true });
  res.headers.append("Set-Cookie", sessionCookie(s.token, s.expiresAt));
  return res;
});
