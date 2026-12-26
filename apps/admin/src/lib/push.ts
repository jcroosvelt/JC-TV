import { createSign } from "node:crypto";
import { webPushProvider } from "./web-push";
import { vapidFor } from "./vapid-store";

/** Fournisseur de push abstrait : le reste du code ne connaît ni FCM ni APNs. */
export interface PushMessage { title: string; body: string; data: Record<string, string> }
export type PushResult = { ok: true } | { ok: false; invalidToken: boolean; error: string };
export interface PushProvider { name: string; send(token: string, msg: PushMessage): Promise<PushResult> }

type Fetch = typeof fetch;
const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64url");

/**
 * Firebase Cloud Messaging (HTTP v1). Les identifiants sont ceux d'un compte de service Firebase fourni PAR L'ÉGLISE
 * via la variable d'environnement FCM_SERVICE_ACCOUNT_JSON (jamais dans le dépôt). Écrit d'après la documentation FCM v1 ;
 * NON VÉRIFIÉ contre un vrai projet Firebase tant qu'un compte de service n'est pas fourni (voir PROJECT_STATUS.md).
 */
export function fcmProvider(serviceAccountJson: string, fetchImpl: Fetch = fetch): PushProvider {
  const sa = JSON.parse(serviceAccountJson) as { project_id: string; client_email: string; private_key: string };
  if (!sa.project_id || !sa.client_email || !sa.private_key) throw new Error("Compte de service FCM incomplet.");
  let cached: { token: string; exp: number } | null = null;

  async function accessToken(): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    if (cached && cached.exp - 60 > now) return cached.token;
    const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
    const claim = b64url(JSON.stringify({
      iss: sa.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600,
    }));
    const sig = createSign("RSA-SHA256").update(`${head}.${claim}`).sign(sa.private_key).toString("base64url");
    const res = await fetchImpl("https://oauth2.googleapis.com/token", {
      method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${head}.${claim}.${sig}` }),
    });
    if (!res.ok) throw new Error(`Jeton FCM refusé (${res.status})`);
    const j = (await res.json()) as { access_token: string; expires_in: number };
    cached = { token: j.access_token, exp: now + j.expires_in };
    return cached.token;
  }

  return {
    name: "fcm",
    async send(token, msg) {
      try {
        const res = await fetchImpl(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/messages:send`, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${await accessToken()}` },
          body: JSON.stringify({ message: { token, notification: { title: msg.title, body: msg.body }, data: msg.data } }),
        });
        if (res.ok) return { ok: true };
        const j = (await res.json().catch(() => ({}))) as { error?: { status?: string; message?: string } };
        const status = j.error?.status ?? String(res.status);
        // Jeton définitivement invalide : on le révoque pour ne plus le solliciter.
        const invalidToken = res.status === 404 || status === "UNREGISTERED" || status === "INVALID_ARGUMENT";
        return { ok: false, invalidToken, error: status.slice(0, 100) };
      } catch (e) {
        return { ok: false, invalidToken: false, error: (e instanceof Error ? e.message : "réseau").slice(0, 100) };
      }
    },
  };
}

let override: PushProvider | null | undefined;
/** Pour les tests : impose un fournisseur (ou null = aucun). */
export function setPushProvider(p: PushProvider | null | undefined) { override = p; }

/**
 * Un jeton qui commence par « { » est un abonnement Web Push (application web) ; les autres sont des jetons FCM (application Android).
 * Chaque envoi est aiguillé vers le bon service ; une église peut n'avoir configuré que l'un des deux.
 */
export function routedProvider(fcm: PushProvider | null, web: PushProvider | null): PushProvider | null {
  if (!fcm && !web) return null;
  if (fcm && !web) return fcm;
  if (web && !fcm) return web;
  return { name: "fcm+web", send: (token, msg) => (token.startsWith("{") ? web! : fcm!).send(token, msg) };
}

/** FCM de l'église, d'après FCM_SERVICE_ACCOUNT_JSON ; une valeur mal collée ne doit pas bloquer les notifications web. */
export function fcmFromEnv(env: Record<string, string | undefined> = process.env): PushProvider | null {
  const sa = env.FCM_SERVICE_ACCOUNT_JSON?.trim();
  if (!sa) return null;
  try { return fcmProvider(sa); }
  catch { console.error("FCM_SERVICE_ACCOUNT_JSON illisible : notifications Android désactivées."); return null; }
}

/** Fournisseur de l'église, ou null si aucun n'est possible (aucun envoi n'est alors simulé). */
export async function getPushProvider(churchId: string): Promise<PushProvider | null> {
  if (override !== undefined) return override;
  const vapid = await vapidFor(churchId);
  return routedProvider(fcmFromEnv(), vapid ? webPushProvider(vapid) : null);
}
