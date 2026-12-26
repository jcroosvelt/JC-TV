import * as webpush from "web-push";
import type { PushMessage, PushProvider, PushResult } from "./push";

/**
 * Notifications de l'application web (PWA) : protocole Web Push (VAPID), sans compte Firebase ni service tiers payant.
 * Les clés VAPID sont créées par le serveur (voir vapid-store.ts) ; on peut aussi les imposer par les variables d'environnement
 * VAPID_PUBLIC_KEY et VAPID_PRIVATE_KEY (jamais dans le dépôt). Facultatif : VAPID_SUBJECT (« mailto:… » ou adresse https ; par défaut l'adresse Vercel de production).
 * Écrit d'après la norme et la documentation de la bibliothèque ; NON VÉRIFIÉ avec un vrai navigateur ni un vrai iPhone (voir PROJECT_STATUS.md).
 */
export interface VapidConfig { publicKey: string; privateKey: string; subject: string }
export interface WebSubscription { endpoint: string; keys: { p256dh: string; auth: string } }

/** Services de push des navigateurs. Le serveur n'envoie JAMAIS vers une autre adresse (sinon un abonné pourrait lui faire appeler un hôte interne). */
const PUSH_HOSTS = ["fcm.googleapis.com", "push.services.mozilla.com", "push.apple.com", "notify.windows.com", "push.microsoft.com"];

export function isAllowedPushEndpoint(raw: string): boolean {
  let u: URL;
  try { u = new URL(raw); } catch { return false; }
  if (u.protocol !== "https:" || u.username || u.password || (u.port && u.port !== "443")) return false;
  return PUSH_HOSTS.some((h) => u.hostname === h || u.hostname.endsWith("." + h));
}

const B64URL = /^[A-Za-z0-9_-]+$/;
/** Abonnement valide → forme canonique (la même chaîne pour le même abonnement : clé d'unicité en base) ; sinon null. */
export function canonicalSubscription(raw: string): string | null {
  let o: unknown;
  try { o = JSON.parse(raw); } catch { return null; }
  const s = o as Partial<WebSubscription> | null;
  if (!s || typeof s.endpoint !== "string" || s.endpoint.length > 1000 || !isAllowedPushEndpoint(s.endpoint)) return null;
  const k = s.keys;
  if (!k || typeof k.p256dh !== "string" || typeof k.auth !== "string") return null;
  if (!B64URL.test(k.p256dh) || k.p256dh.length < 60 || k.p256dh.length > 100 || !B64URL.test(k.auth) || k.auth.length < 16 || k.auth.length > 40) return null;
  return JSON.stringify({ endpoint: s.endpoint, keys: { p256dh: k.p256dh, auth: k.auth } });
}

export function vapidFromEnv(env: Record<string, string | undefined> = process.env): VapidConfig | null {
  const publicKey = env.VAPID_PUBLIC_KEY?.trim(), privateKey = env.VAPID_PRIVATE_KEY?.trim();
  if (!publicKey || !privateKey) return null;
  const subject = vapidSubject(env);
  return subject ? { publicKey, privateKey, subject } : null;
}

/** Contact exigé par les services de push : VAPID_SUBJECT, sinon l'adresse Vercel de production. */
export function vapidSubject(env: Record<string, string | undefined> = process.env): string | null {
  const subject = env.VAPID_SUBJECT?.trim() || (env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : "");
  return /^(mailto:[^@\s]+@[^@\s]+|https:\/\/[^\s]+)$/.test(subject) ? subject : null;
}

type Sender = (sub: WebSubscription, payload: string, options: webpush.RequestOptions) => Promise<unknown>;

export function webPushProvider(cfg: VapidConfig, sender: Sender = (sub, payload, options) => webpush.sendNotification(sub, payload, options)): PushProvider {
  const options: webpush.RequestOptions = { vapidDetails: { subject: cfg.subject, publicKey: cfg.publicKey, privateKey: cfg.privateKey }, TTL: 86400, urgency: "normal", timeout: 10000 };
  return {
    name: "web",
    async send(token: string, msg: PushMessage): Promise<PushResult> {
      const c = canonicalSubscription(token);
      if (!c) return { ok: false, invalidToken: true, error: "ABONNEMENT_INVALIDE" };
      // Charge utile : texte public de la campagne uniquement (même règle que FCM).
      const payload = JSON.stringify({ title: msg.title, body: msg.body, data: msg.data });
      try { await sender(JSON.parse(c) as WebSubscription, payload, options); return { ok: true }; }
      catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) return { ok: false, invalidToken: true, error: `HTTP_${code}` };   // abonnement expiré ou supprimé
        return { ok: false, invalidToken: false, error: code ? `HTTP_${code}` : "réseau" };
      }
    },
  };
}
