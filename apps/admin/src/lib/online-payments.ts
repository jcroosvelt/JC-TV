import { createHash } from "node:crypto";
import { z } from "zod";
import { withChurch, type Tx } from "./db";
import { orderChanged } from "./auto-notify";
import { AuthError, type SessionInfo } from "./auth";
import { getPaymentProvider, type ProviderStatus } from "./payment-providers";
import { restock } from "./shop";
import { DonationInput } from "./payments";

const bad = (m = "Requête invalide.") => new AuthError(400, m);
const ev = (tx: Tx, churchId: string, tid: string, actor: string | null, event: string, detail = "") =>
  tx.query("INSERT INTO payment_events(church_id,transaction_id,actor_user_id,event,detail) VALUES ($1,$2,$3,$4,$5)", [churchId, tid, actor, event, detail]);

/* ---------- Démarrage d'un paiement en ligne ---------- */
const CheckoutInput = z.discriminatedUnion("target", [
  z.object({ target: z.literal("order"), orderId: z.string().uuid(), methodId: z.string().uuid() }).strict(),
  z.object({ target: z.literal("donation"), methodId: z.string().uuid(), donation: DonationInput.omit({ methodId: true, payerReference: true }) }).strict(),
]);

/**
 * Crée une transaction « en cours » puis demande au fournisseur une page de paiement. Ne confirme RIEN :
 * la confirmation n'arrive que par applyProviderNotification (notification authentique + re-vérification directe).
 */
export async function startOnlineCheckout(a: SessionInfo, raw: unknown) {
  const p = CheckoutInput.safeParse(raw);
  if (!p.success) throw bad(p.error.issues[0]?.message);
  const d = p.data;
  const prep = await withChurch(a.churchId, async (tx) => {
    const m = (await tx.query("SELECT provider FROM payment_methods WHERE id = $1 AND enabled AND kind = 'online'", [d.methodId])).rows[0];
    if (!m) throw bad("Moyen de paiement indisponible.");
    const provider = getPaymentProvider(m.provider);
    if (!provider) throw new AuthError(503, "Le paiement en ligne n'est pas disponible pour le moment.");
    let amount: number, currency: string, orderId: string | null = null, donationId: string | null = null;
    if (d.target === "order") {
      const o = (await tx.query("SELECT status, total_cents, currency FROM orders WHERE id = $1 AND user_id = $2 FOR UPDATE", [d.orderId, a.userId])).rows[0];
      if (!o) throw new AuthError(404, "Commande introuvable.");
      if (o.status !== "pending_payment") throw new AuthError(409, "Cette commande n'attend pas de paiement.");
      if ((await tx.query("SELECT 1 FROM payment_transactions WHERE order_id = $1 AND status IN ('pending','to_verify','confirmed')", [d.orderId])).rowCount)
        throw new AuthError(409, "Un paiement est déjà en cours pour cette commande.");
      amount = o.total_cents; currency = o.currency; orderId = d.orderId;
    } else {
      const x = d.donation;
      donationId = (await tx.query("INSERT INTO donations(church_id,user_id,amount_cents,currency,fund,note) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id",
        [a.churchId, a.userId, x.amountCents, x.currency, x.fund, x.note])).rows[0].id;
      amount = x.amountCents; currency = x.currency;
    }
    const t = (await tx.query(
      `INSERT INTO payment_transactions(church_id,order_id,donation_id,method_id,amount_cents,currency,status,provider) VALUES ($1,$2,$3,$4,$5,$6,'pending',$7) RETURNING id`,
      [a.churchId, orderId, donationId, d.methodId, amount, currency, m.provider])).rows[0].id as string;
    await ev(tx, a.churchId, t, a.userId, "checkout_started");
    return { provider, tid: t, amount, currency, donationId };
  });
  try {
    const r = await prep.provider.createCheckout({ transactionId: prep.tid, amountCents: prep.amount, currency: prep.currency, description: "Paiement paroisse", returnUrl: null });
    if (!/^https:\/\/[^\s]+$/.test(r.redirectUrl) || !r.providerRef) throw new Error("Réponse du fournisseur invalide.");
    await withChurch(a.churchId, (tx) => tx.query("UPDATE payment_transactions SET provider_ref = $2 WHERE id = $1", [prep.tid, r.providerRef]));
    return { transactionId: prep.tid, redirectUrl: r.redirectUrl };
  } catch (e) {
    await withChurch(a.churchId, async (tx) => {
      await tx.query("UPDATE payment_transactions SET status = 'failed' WHERE id = $1 AND status = 'pending'", [prep.tid]);
      if (prep.donationId) await tx.query("UPDATE donations SET status = 'rejected' WHERE id = $1", [prep.donationId]);
      await ev(tx, a.churchId, prep.tid, null, "provider_failed", "création de la page de paiement impossible");
    });
    console.error("paiement en ligne : échec de création", e instanceof Error ? e.message : "inconnu");   // jamais le contenu de la réponse
    throw new AuthError(502, "Le service de paiement n'a pas répondu. Réessayez plus tard.");
  }
}

/* ---------- Notification du fournisseur ---------- */
export type NotificationOutcome = "applied" | "ignored" | "mismatch" | "unknown_transaction" | "duplicate";

const record = (tx: Tx, churchId: string, provider: string, eventId: string, sha: string, outcome: string) =>
  tx.query("INSERT INTO provider_webhook_events(church_id,provider,event_id,payload_sha256,outcome) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING", [churchId, provider, eventId, sha, outcome]);

/**
 * Traite une notification : authenticité (signature) → événement déjà vu ? → RE-VÉRIFICATION directe auprès du fournisseur →
 * comparaison montant/devise → transition d'état. Le corps de la notification n'est jamais cru sur parole.
 */
export async function applyProviderNotification(churchId: string, providerId: string, rawBody: string, headers: Headers): Promise<{ outcome: NotificationOutcome }> {
  const provider = getPaymentProvider(providerId);
  if (!provider) throw new AuthError(404, "Fournisseur inconnu.");
  if (rawBody.length > 65536) throw bad("Notification invalide.");
  let event;
  try { event = provider.verifyWebhook(rawBody, headers); }
  catch { throw bad("Notification invalide."); }              // message volontairement vague : rien à apprendre à un attaquant
  const sha = createHash("sha256").update(rawBody).digest("hex");

  const known = await withChurch(churchId, async (tx) => {
    if ((await tx.query("SELECT 1 FROM provider_webhook_events WHERE provider = $1 AND event_id = $2", [providerId, event.eventId])).rowCount) return "duplicate" as const;
    const t = (await tx.query("SELECT id FROM payment_transactions WHERE provider = $1 AND provider_ref = $2", [providerId, event.providerRef])).rows[0];
    if (!t) { await record(tx, churchId, providerId, event.eventId, sha, "unknown_transaction"); return "unknown" as const; }
    return "ok" as const;
  });
  if (known === "duplicate") return { outcome: "duplicate" };
  if (known === "unknown") return { outcome: "unknown_transaction" };

  let status: ProviderStatus;
  try { status = await provider.fetchStatus(event.providerRef); }
  catch { throw new AuthError(502, "Vérification auprès du fournisseur impossible."); }   // le fournisseur réessaiera : rien n'est enregistré

  let notice: { order: string; what: "paid" | "cancelled" } | null = null;
  const result = await withChurch(churchId, async (tx) => {
    const t = (await tx.query("SELECT id, order_id, donation_id, status, amount_cents, currency FROM payment_transactions WHERE provider = $1 AND provider_ref = $2 FOR UPDATE", [providerId, event.providerRef])).rows[0];
    if (!t) return { outcome: "unknown_transaction" as const };
    if ((await tx.query("SELECT 1 FROM provider_webhook_events WHERE provider = $1 AND event_id = $2", [providerId, event.eventId])).rowCount) return { outcome: "duplicate" as const };
    let outcome: Exclude<NotificationOutcome, "duplicate" | "unknown_transaction"> = "ignored";

    if (status.state === "succeeded" && ["pending", "to_verify"].includes(t.status)) {
      if (status.amountCents !== t.amount_cents || status.currency !== t.currency) {
        await tx.query("UPDATE payment_transactions SET status = 'to_verify', needs_review = true WHERE id = $1", [t.id]);
        if (t.order_id) await tx.query("UPDATE orders SET status = 'payment_to_verify', updated_at = now() WHERE id = $1 AND status = 'pending_payment'", [t.order_id]);
        await ev(tx, churchId, t.id, null, "mismatch", "montant ou devise différents de ceux attendus");
        outcome = "mismatch";
      } else {
        await tx.query("UPDATE payment_transactions SET status = 'confirmed', verified_at = now() WHERE id = $1", [t.id]);
        if (t.order_id) await tx.query("UPDATE orders SET status = 'paid', updated_at = now() WHERE id = $1 AND status IN ('pending_payment','payment_to_verify')", [t.order_id]);
        else await tx.query("UPDATE donations SET status = 'confirmed' WHERE id = $1", [t.donation_id]);
        await ev(tx, churchId, t.id, null, "provider_confirmed");
        if (t.order_id) notice = { order: t.order_id, what: "paid" };
        outcome = "applied";
      }
    } else if (status.state === "failed" && t.status === "pending") {
      await tx.query("UPDATE payment_transactions SET status = 'failed' WHERE id = $1", [t.id]);
      if (t.donation_id) await tx.query("UPDATE donations SET status = 'rejected' WHERE id = $1", [t.donation_id]);
      await ev(tx, churchId, t.id, null, "provider_failed");
      outcome = "applied";
    } else if (status.state === "refunded" && t.status === "confirmed") {
      await tx.query("UPDATE payment_transactions SET status = 'refunded', verified_at = now() WHERE id = $1", [t.id]);
      if (t.order_id) {
        const o = (await tx.query("SELECT status FROM orders WHERE id = $1 FOR UPDATE", [t.order_id])).rows[0];
        if (o && o.status !== "completed") { await tx.query("UPDATE orders SET status = 'cancelled', updated_at = now() WHERE id = $1", [t.order_id]); await restock(tx, t.order_id); notice = { order: t.order_id, what: "cancelled" }; }
        else await tx.query("UPDATE payment_transactions SET needs_review = true WHERE id = $1", [t.id]);   // commande déjà remise : décision humaine
      } else await tx.query("UPDATE donations SET status = 'rejected' WHERE id = $1", [t.donation_id]);
      await ev(tx, churchId, t.id, null, "provider_refunded");
      outcome = "applied";
    }
    await record(tx, churchId, providerId, event.eventId, sha, outcome);
    return { outcome };
  });
  const n = notice as { order: string; what: "paid" | "cancelled" } | null;
  if (n) await orderChanged(churchId, n.order, n.what);
  return result;
}

/** Les paiements en ligne restés « en cours » trop longtemps expirent (la commande redevient payable). Idempotent. */
export async function expirePendingOnline(churchId: string, olderThanMinutes = 120) {
  return withChurch(churchId, async (tx) => {
    const rows = (await tx.query(
      `UPDATE payment_transactions SET status = 'expired' WHERE status = 'pending' AND created_at < now() - make_interval(mins => $1) RETURNING id, donation_id`, [olderThanMinutes])).rows;
    for (const r of rows) {
      await ev(tx, churchId, r.id, null, "expired");
      if (r.donation_id) await tx.query("UPDATE donations SET status = 'rejected' WHERE id = $1", [r.donation_id]);
    }
    return rows.length;
  });
}
