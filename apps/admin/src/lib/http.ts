import { NextResponse } from "next/server";
import { AuthError, validateSession, type SessionInfo } from "./auth";
import { resolveChurchId } from "./db";

export const COOKIE = "jctv_session";

export async function currentChurchId(): Promise<string> {
  const slug = process.env.CHURCH_SLUG;
  if (!slug) throw new Error("CHURCH_SLUG manquant : une instance = une église");
  const id = await resolveChurchId(slug);
  if (!id) throw new AuthError(404, "Église introuvable ou inactive.");
  return id;
}

export function tokenFrom(req: Request): string | null {
  const h = req.headers.get("authorization");
  if (h?.startsWith("Bearer ")) return h.slice(7).trim();
  const c = req.headers.get("cookie")?.split(/;\s*/).find((x) => x.startsWith(COOKIE + "="));
  return c ? decodeURIComponent(c.slice(COOKIE.length + 1)) : null;
}

/** Protection CSRF pour les requêtes mutantes à cookie : JSON obligatoire + Origin identique à l'hôte. */
export function assertSameOrigin(req: Request) {
  if (!(req.headers.get("content-type") ?? "").includes("application/json")) throw new AuthError(400, "JSON requis.");
  if (req.headers.get("authorization")) return;               // client mobile à jeton : pas de CSRF par cookie
  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== req.headers.get("host")) throw new AuthError(403, "Origine refusée.");
}

export async function session(req: Request): Promise<{ churchId: string; s: SessionInfo | null }> {
  const churchId = await currentChurchId();
  return { churchId, s: await validateSession(churchId, tokenFrom(req)) };
}

export function handle(fn: (req: Request) => Promise<Response>) {
  return async (req: Request) => {
    try { return await fn(req); }
    catch (e) {
      if (e instanceof AuthError) return NextResponse.json({ error: e.message }, { status: e.status });
      console.error("erreur serveur", e instanceof Error ? e.message : "inconnue");
      return NextResponse.json({ error: "Erreur serveur." }, { status: 500 });
    }
  };
}

export function sessionCookie(token: string, expires: Date) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Expires=${expires.toUTCString()}${secure}`;
}
