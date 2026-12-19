import { NextResponse } from "next/server";
import { AuthError, validateSession, type SessionInfo } from "./auth";
import { resolveChurchId } from "./db";

import { rateLimit } from "./rate-limit";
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

/** Adresse du client telle que transmise par Vercel (l'en-tête est écrasé par la plateforme, donc non falsifiable de l'extérieur). */
export function clientIp(req: Request): string {
  const f = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip")?.trim() || "inconnue";
  return f.slice(0, 64);
}

/** Limite par adresse IP et par action, avant tout travail (base, hachage). Compteur par instance : voir docs/DEPLOYMENT.md pour la limite globale du pare-feu Vercel. */
export function throttleIp(req: Request, action: string, max: number, windowMs: number) {
  const r = rateLimit(`ip:${action}:${clientIp(req)}`, max, windowMs);
  if (!r.ok) throw new AuthError(429, `Trop de tentatives. Réessayez dans ${r.retryAfterSec} s.`);
}

/** Envoi binaire (segment audio) : jeton Bearer, ou à défaut cookie + en-tête Origin obligatoire et identique à l'hôte (protection CSRF). */
export function assertSameOriginBinary(req: Request) {
  if (req.headers.get("authorization")) return;
  const origin = req.headers.get("origin");
  if (!origin || new URL(origin).host !== req.headers.get("host")) throw new AuthError(403, "Origine refusée.");
}
