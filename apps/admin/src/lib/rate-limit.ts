/**
 * Limiteur à fenêtre fixe, en mémoire, par instance.
 * Limite honnête : sur Vercel (serverless), chaque instance a son propre compteur. Ce garde-fou coupe les rafales
 * avant tout travail (base, cryptographie) ; la limitation globale se règle dans le pare-feu Vercel (voir docs/DEPLOYMENT.md).
 */
/** Notifications de paiement acceptées par minute et par fournisseur (par instance). */
export const WEBHOOK_MAX_PER_MINUTE = 120;
const MAX_KEYS = 1000;
const buckets = new Map<string, { start: number; count: number }>();

export function rateLimit(key: string, max: number, windowMs: number, now = Date.now()): { ok: boolean; retryAfterSec: number } {
  let b = buckets.get(key);
  if (!b || now - b.start >= windowMs) {
    if (!b && buckets.size >= MAX_KEYS) {
      for (const [k, v] of buckets) if (now - v.start >= windowMs) buckets.delete(k);
      if (buckets.size >= MAX_KEYS) buckets.clear(); // borne mémoire : on préfère oublier que grossir sans limite
    }
    b = { start: now, count: 0 };
    buckets.set(key, b);
  }
  b.count += 1;
  return { ok: b.count <= max, retryAfterSec: Math.max(1, Math.ceil((b.start + windowMs - now) / 1000)) };
}

export function resetRateLimits() { buckets.clear(); }
