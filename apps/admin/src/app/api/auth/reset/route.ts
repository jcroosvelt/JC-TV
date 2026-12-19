import { NextResponse } from "next/server";
import { z } from "zod";
import { AuthError } from "@/lib/auth";
import { resetPasswordWithToken } from "@/lib/password-reset";
import { assertSameOrigin, currentChurchId, handle, throttleIp } from "@/lib/http";

export const POST = handle(async (req) => {
  assertSameOrigin(req);
  throttleIp(req, "reset", 10, 600_000);
  const p = z.object({ token: z.string().min(20).max(100), password: z.string().min(1).max(200) }).strict().safeParse(await req.json().catch(() => null));
  if (!p.success) throw new AuthError(400, "Requête invalide.");
  await resetPasswordWithToken(await currentChurchId(), p.data.token, p.data.password);
  return NextResponse.json({ ok: true });
});
