import { NextResponse } from "next/server";
import { z } from "zod";
import { AuthError } from "@/lib/auth";
import { requestPasswordReset } from "@/lib/password-reset";
import { assertSameOrigin, currentChurchId, handle, throttleIp } from "@/lib/http";

/** « Mot de passe oublié » : transmet la demande à l'administrateur. Réponse identique que le compte existe ou non. */
export const POST = handle(async (req) => {
  assertSameOrigin(req);
  throttleIp(req, "forgot", 10, 3_600_000);
  const p = z.object({ email: z.string().max(254) }).strict().safeParse(await req.json().catch(() => null));
  if (!p.success) throw new AuthError(400, "Requête invalide.");
  await requestPasswordReset(await currentChurchId(), p.data.email);
  return NextResponse.json({ ok: true });
});
