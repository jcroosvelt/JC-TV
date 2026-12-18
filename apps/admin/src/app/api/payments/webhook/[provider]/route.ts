import { NextResponse } from "next/server";
import { handle, currentChurchId } from "@/lib/http";
import { applyProviderNotification } from "@/lib/online-payments";

/**
 * Notification serveur à serveur d'un fournisseur de paiement. Pas de session ni de contrôle d'origine (ce n'est pas un navigateur) :
 * l'authenticité repose sur la signature du fournisseur ET sur la re-vérification directe de l'état (voir payment-providers.ts).
 */
type Ctx = { params: Promise<{ provider: string }> };
export async function POST(req: Request, ctx: Ctx) {
  const { provider } = await ctx.params;
  return handle(async (r) => {
    const raw = await r.text();
    const out = await applyProviderNotification(await currentChurchId(), provider, raw, r.headers);
    return NextResponse.json({ ok: true, outcome: out.outcome }, { headers: { "cache-control": "no-store" } });
  })(req);
}
