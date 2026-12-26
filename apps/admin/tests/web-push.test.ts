import { fcmFromEnv } from "@/lib/push";
import { describe, expect, it } from "vitest";
import { createECDH, randomBytes } from "node:crypto";
import * as webpush from "web-push";
import { canonicalSubscription, isAllowedPushEndpoint, vapidFromEnv, webPushProvider, type WebSubscription } from "@/lib/web-push";
import { routedProvider, type PushProvider } from "@/lib/push";

/** Un vrai abonnement de navigateur est fabriqué ici : clé publique P-256 + secret d'authentification (aucune donnée réelle). */
function subscription(endpoint = "https://fcm.googleapis.com/fcm/send/abc123"): WebSubscription {
  const e = createECDH("prime256v1"); e.generateKeys();
  return { endpoint, keys: { p256dh: e.getPublicKey().toString("base64url"), auth: randomBytes(16).toString("base64url") } };
}
const vapid = (() => { const k = webpush.generateVAPIDKeys(); return { ...k, subject: "mailto:contact@eglise.example" }; })();
const cfg = { publicKey: vapid.publicKey, privateKey: vapid.privateKey, subject: vapid.subject };

describe("adresses de push autorisées", () => {
  it("n'accepte que les services des navigateurs, en https", () => {
    for (const ok of ["https://fcm.googleapis.com/fcm/send/x", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://web.push.apple.com/x", "https://wns2-par02p.notify.windows.com/w/?token=x"]) expect(isAllowedPushEndpoint(ok), ok).toBe(true);
    for (const no of ["http://fcm.googleapis.com/x", "https://evil.example/x", "https://fcm.googleapis.com.evil.example/x", "https://127.0.0.1/x", "https://169.254.169.254/latest", "https://user:pw@fcm.googleapis.com/x", "https://fcm.googleapis.com:8443/x", "javascript:alert(1)", "pas une adresse"]) expect(isAllowedPushEndpoint(no), no).toBe(false);
  });
});

describe("abonnement web : forme canonique", () => {
  it("accepte un abonnement valide et le normalise (champs en trop retirés, même chaîne à chaque fois)", () => {
    const s = subscription();
    const a = canonicalSubscription(JSON.stringify({ ...s, expirationTime: null, extra: 1 }));
    expect(a).toBe(JSON.stringify(s));
    expect(canonicalSubscription(JSON.stringify({ keys: s.keys, endpoint: s.endpoint }))).toBe(a);
  });
  it("refuse tout le reste", () => {
    const s = subscription();
    for (const bad of ["", "pas du json", "null", "[]", JSON.stringify({ endpoint: s.endpoint }), JSON.stringify({ ...s, endpoint: "https://evil.example/x" }),
      JSON.stringify({ ...s, keys: { ...s.keys, auth: "***" } }), JSON.stringify({ ...s, keys: { ...s.keys, p256dh: "court" } }), JSON.stringify({ ...s, keys: { p256dh: 1, auth: 2 } })])
      expect(canonicalSubscription(bad), bad).toBeNull();
  });
});

describe("configuration FCM", () => {
  it("une valeur absente ou mal collée désactive Android sans erreur", () => {
    expect(fcmFromEnv({})).toBeNull();
    expect(fcmFromEnv({ FCM_SERVICE_ACCOUNT_JSON: "pas du json" })).toBeNull();
    expect(fcmFromEnv({ FCM_SERVICE_ACCOUNT_JSON: "{}" })).toBeNull();
    expect(fcmFromEnv({ FCM_SERVICE_ACCOUNT_JSON: JSON.stringify({ project_id: "p", client_email: "a@b.c", private_key: "k" }) })?.name).toBe("fcm");
  });
});

describe("configuration VAPID", () => {
  it("exige les deux clés et un sujet valide ; sujet par défaut = adresse Vercel de production", () => {
    expect(vapidFromEnv({})).toBeNull();
    expect(vapidFromEnv({ VAPID_PUBLIC_KEY: "a" })).toBeNull();
    expect(vapidFromEnv({ VAPID_PUBLIC_KEY: "a", VAPID_PRIVATE_KEY: "b" })).toBeNull();                              // pas de sujet
    expect(vapidFromEnv({ VAPID_PUBLIC_KEY: "a", VAPID_PRIVATE_KEY: "b", VAPID_SUBJECT: "http://x" })).toBeNull();   // sujet invalide
    expect(vapidFromEnv({ VAPID_PUBLIC_KEY: "a", VAPID_PRIVATE_KEY: "b", VAPID_SUBJECT: "mailto:a@b.c" })).toEqual({ publicKey: "a", privateKey: "b", subject: "mailto:a@b.c" });
    expect(vapidFromEnv({ VAPID_PUBLIC_KEY: "a", VAPID_PRIVATE_KEY: "b", VERCEL_PROJECT_PRODUCTION_URL: "jc-tv.vercel.app" })?.subject).toBe("https://jc-tv.vercel.app");
  });
});

describe("fournisseur Web Push (sans réseau)", () => {
  const msg = { title: "Messe", body: "Ce soir à 18 h", data: { category: "events", campaignId: "c1" } };
  it("envoie la charge utile publique et classe les erreurs", async () => {
    const calls: { sub: WebSubscription; payload: string }[] = [];
    let status = 0;
    const p = webPushProvider(cfg, async (sub, payload) => { calls.push({ sub, payload }); if (status) throw Object.assign(new Error("x"), { statusCode: status }); });
    const s = subscription(), token = JSON.stringify(s);
    expect(await p.send(token, msg)).toEqual({ ok: true });
    expect(JSON.parse(calls[0]!.payload)).toEqual(msg);
    expect(calls[0]!.sub).toEqual(s);
    status = 410; expect(await p.send(token, msg)).toEqual({ ok: false, invalidToken: true, error: "HTTP_410" });
    status = 404; expect(await p.send(token, msg)).toMatchObject({ ok: false, invalidToken: true });
    status = 503; expect(await p.send(token, msg)).toEqual({ ok: false, invalidToken: false, error: "HTTP_503" });
    expect(await p.send("jeton-fcm-xxxxxxxxxxxxxxxxxxxx", msg)).toMatchObject({ ok: false, invalidToken: true });
    expect(calls).toHaveLength(4);   // le jeton qui n'est pas un abonnement n'a jamais atteint le réseau
  });
  it("la bibliothèque chiffre vraiment la charge utile pour ce navigateur (requête construite, signature VAPID présente)", async () => {
    const s = subscription();
    const d = webpush.generateRequestDetails(s, JSON.stringify(msg), { vapidDetails: { subject: cfg.subject, publicKey: cfg.publicKey, privateKey: cfg.privateKey }, TTL: 86400 });
    expect(d.endpoint).toBe(s.endpoint);
    expect(d.method).toBe("POST");
    expect(String((d.headers as Record<string, string>).Authorization)).toMatch(/^vapid t=.+, k=.+/);
    expect((d.headers as Record<string, string>)["Content-Encoding"]).toBe("aes128gcm");
    expect(Buffer.isBuffer(d.body)).toBe(true);
    expect((d.body as Buffer).includes(Buffer.from("Ce soir"))).toBe(false);   // chiffré : le texte n'apparaît pas en clair
  });
});

describe("aiguillage FCM / Web Push", () => {
  const mk = (name: string): PushProvider & { got: string[] } => { const got: string[] = []; return { name, got, async send(t) { got.push(t); return { ok: true }; } }; };
  it("choisit le service d'après le jeton ; un seul service configuré = utilisé seul", async () => {
    const f = mk("fcm"), w = mk("web");
    expect(routedProvider(null, null)).toBeNull();
    expect(routedProvider(f, null)).toBe(f);
    expect(routedProvider(null, w)).toBe(w);
    const r = routedProvider(f, w)!;
    expect(r.name).toBe("fcm+web");
    await r.send("jeton-android-xxxxxxxxxxxxxxxx", { title: "t", body: "b", data: {} });
    await r.send('{"endpoint":"https://fcm.googleapis.com/x"}', { title: "t", body: "b", data: {} });
    expect(f.got).toEqual(["jeton-android-xxxxxxxxxxxxxxxx"]);
    expect(w.got).toEqual(['{"endpoint":"https://fcm.googleapis.com/x"}']);
  });
});
