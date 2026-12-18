/**
 * Paiements en ligne : abstraction de fournisseur (ADR-016). Le reste du code ne connaît AUCUN fournisseur précis.
 *
 * Règles non négociables, valables pour tout fournisseur branché plus tard :
 *  1. Un paiement n'est confirmé que si (a) la notification est authentique (signature vérifiée par verifyWebhook) ET
 *     (b) l'état est RE-VÉRIFIÉ directement auprès du fournisseur (fetchStatus). Le corps de la notification seul ne suffit jamais.
 *  2. Montant et devise du fournisseur doivent correspondre à ceux de la transaction ; sinon : examen humain, jamais « payé ».
 *  3. Le retour du client sur l'application (redirection) n'est qu'une information d'affichage : il ne confirme rien.
 *  4. Les identifiants du fournisseur vivent dans les variables d'environnement du serveur de l'église, jamais dans le dépôt ni en base.
 *
 * Aucune implémentation réelle n'existe encore : chaque fournisseur (MonCash, NatCash, PayPal, carte…) doit d'abord faire
 * l'objet d'une vérification de ses conditions, API et capacités dans le pays visé (voir docs/PAYMENTS.md).
 */
export type ProviderPaymentState = "succeeded" | "failed" | "refunded" | "pending";

export interface CheckoutRequest {
  transactionId: string;        // notre identifiant : à transmettre comme référence marchande
  amountCents: number;
  currency: string;
  description: string;          // texte neutre, sans donnée personnelle
  returnUrl: string | null;     // adresse https de retour d'affichage (facultative)
}
export interface CheckoutResult { providerRef: string; redirectUrl: string }

export interface WebhookEvent {
  eventId: string;              // identifiant unique de l'événement chez le fournisseur (idempotence)
  providerRef: string;
  state: ProviderPaymentState;  // état ANNONCÉ : à re-vérifier avec fetchStatus avant d'agir
}
export interface ProviderStatus { state: ProviderPaymentState; amountCents: number; currency: string }

export interface PaymentProvider {
  /** Identifiant stable : minuscules, chiffres, « _ » (ex. « moncash »). Stocké dans payment_methods.provider. */
  id: string;
  createCheckout(req: CheckoutRequest): Promise<CheckoutResult>;
  /** Vérifie l'authenticité (signature) sur le CORPS BRUT et les en-têtes ; lève une erreur si elle est invalide. */
  verifyWebhook(rawBody: string, headers: Headers): WebhookEvent;
  /** Interroge directement le fournisseur (source de vérité). */
  fetchStatus(providerRef: string): Promise<ProviderStatus>;
}

const registry = new Map<string, PaymentProvider>();
const ID = /^[a-z][a-z0-9_]{1,29}$/;

export function registerPaymentProvider(p: PaymentProvider) {
  if (!ID.test(p.id)) throw new Error("Identifiant de fournisseur invalide.");
  registry.set(p.id, p);
}
export function unregisterPaymentProvider(id: string) { registry.delete(id); }
export function getPaymentProvider(id: string): PaymentProvider | undefined { return registry.get(id); }
export function availableProviders(): string[] { return [...registry.keys()].sort(); }

/**
 * Point d'entrée de l'enregistrement des fournisseurs réels. VIDE volontairement : aucun fournisseur n'est vérifié ni activé.
 * Un futur fournisseur s'ajoute ici, uniquement si ses variables d'environnement sont présentes.
 */
export function initPaymentProvidersFromEnv(_env: NodeJS.ProcessEnv = process.env) {
  /* aucun fournisseur actif */
}
