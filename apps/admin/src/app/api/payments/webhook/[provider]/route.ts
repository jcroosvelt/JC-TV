import { NextResponse } from "next/server";
import { handle, currentChurchId } from "@/lib/http";
import { applyProviderNotification } from "@/lib/online-payments";
import { rateLimit, WEBHOOK_MAX_PER_MINUTE } from "@/lib/rate-limit";

/**
 * Notification serveur à serveur d'un fournisseur de paiement. Pas de session ni de contrôle d'origine (ce n'est pas un navigateur) :
 * l'authenticité repose sur la signature du fournisseur ET sur la re-vérification directe de l'état (voir payment-providers.ts).
 */
type Ctx = { params: Promise<{ provider: string }> };
export async function POST(req: Request, ctx: Ctx) {
  const { provider } = await ctx.params;
  return handle(async (r) => {
    // Avant toute lecture du corps, toute base de données, toute cryptographie.
    const lim = rateLimit(`webhook:${provider.slice(0, 40)}`, WEBHOOK_MAX_PER_MINUTE, 60_000);
    if (!lim.ok) return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "retry-after": String(lim.retryAfterSec), "cache-control": "no-store" } });
    const raw = await r.text();
    const out = await applyProviderNotification(await currentChurchId(), provider, raw, r.headers);
    return NextResponse.json({ ok: true, outcome: out.outcome }, { headers: { "cache-control": "no-store" } });
  })(req);
}
