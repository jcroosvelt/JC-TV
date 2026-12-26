import { NextResponse } from "next/server";
import { AuthError, requireSession, SESSION_DAYS } from "@/lib/auth";
import { handle, session, sessionCookie, tokenFrom } from "@/lib/http";

/**
 * Ouvre le tableau de bord depuis l'application sans nouvelle connexion : transforme le jeton « Bearer » de l'app en cookie HttpOnly.
 * Seul l'en-tête Authorization est accepté : un autre site ne peut pas l'ajouter à une navigation (pas de fixation de session).
 */
async function open(req: Request) {
  if (!req.headers.get("authorization")?.startsWith("Bearer ")) throw new AuthError(401, "Jeton requis.");
  const { s } = await session(req);
  requireSession(s);
  return sessionCookie(tokenFrom(req)!, new Date(Date.now() + SESSION_DAYS * 86400_000));
}

/** Application Android : la vue web charge cette adresse et suit la redirection. */
export const GET = handle(async (req) => {
  const cookie = await open(req);
  return new NextResponse(null, { status: 303, headers: { location: "/dashboard?app=1", "set-cookie": cookie, "cache-control": "no-store" } });
});

/** Application installée (PWA) : appel en arrière-plan, puis navigation vers /dashboard. */
export const POST = handle(async (req) => {
  const cookie = await open(req);
  return new NextResponse(null, { status: 204, headers: { "set-cookie": cookie, "cache-control": "no-store" } });
});
