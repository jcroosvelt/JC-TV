import { NextResponse } from "next/server";
import { z } from "zod";
import { AuthError } from "@/lib/auth";
import { registerMember } from "@/lib/register";
import { assertSameOrigin, throttleIp, currentChurchId, handle, sessionCookie } from "@/lib/http";

const Body = z.object({
  email: z.string().email().max(254), displayName: z.string().trim().min(1).max(100), password: z.string().min(1).max(200),
  acceptTerms: z.boolean(), client: z.enum(["web", "mobile"]).default("web"),
}).strict();

export const POST = handle(async (req) => {
  assertSameOrigin(req);
  throttleIp(req, "register", 10, 600000);
  const p = Body.safeParse(await req.json().catch(() => null));
  if (!p.success) throw new AuthError(400, "Requête invalide.");
  const s = await registerMember(await currentChurchId(), p.data.email, p.data.displayName, p.data.password, p.data.acceptTerms, p.data.client);
  const res = NextResponse.json(p.data.client === "mobile" ? { token: s.token, expiresAt: s.expiresAt } : { ok: true }, { status: 201 });
  res.headers.append("Set-Cookie", sessionCookie(s.token, s.expiresAt));
  return res;
});
