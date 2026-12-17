import { NextResponse } from "next/server";
import { z } from "zod";
import { AuthError, createInvitation, requirePermission } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";

const Body = z.object({ email: z.string().email().max(254), role: z.string().min(1).max(40) });

export const POST = handle(async (req) => {
  assertSameOrigin(req);
  const { s } = await session(req);
  const actor = requirePermission(s, "members.manage");
  const p = Body.safeParse(await req.json().catch(() => null));
  if (!p.success) throw new AuthError(400, "Requête invalide.");
  const inv = await createInvitation(actor, p.data.email, p.data.role);
  // Le jeton n'est PAS renvoyé en production : il partira par e-mail (lot Notifications).
  return NextResponse.json({ invitationId: inv.invitationId, expiresAt: inv.expiresAt, ...(process.env.NODE_ENV !== "production" && { devToken: inv.token }) }, { status: 201 });
});
