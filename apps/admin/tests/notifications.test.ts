import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { migrate } from "../../../database/migrate.mjs";
import { setPool } from "@/lib/db";
import { hashPassword } from "@/lib/password";
import { login, validateSession, type SessionInfo } from "@/lib/auth";
import { cancelCampaign, createCampaign, getPreferences, listCampaigns, myDevices, myInbox, registerDevice, removeDevice, runDueCampaigns, sendCampaign, setPreferences } from "@/lib/notifications";
import { fcmProvider, setPushProvider, type PushMessage, type PushProvider } from "@/lib/push";
import { assertCronAuth, runJobs } from "@/lib/jobs";
import { processDeletion } from "@/lib/profile";
import { generateKeyPairSync } from "node:crypto";
import { vapidFor } from "@/lib/vapid-store";

const ADMIN_URL = process.env.TEST_ADMIN_URL ?? "postgres://postgres@localhost:5433/postgres";
const DB = `jctv_notif_${process.pid}`;
const url = ADMIN_URL.replace(/\/[^/]*$/, `/${DB}`);
const PW = "motdepasse-solide-1";
let owner: pg.Client, appPool: pg.Pool, A: string, B: string, eventId: string;
let admin: SessionInfo, m1: SessionInfo, m2: SessionInfo, m3: SessionInfo, adminB: SessionInfo;
const tok = (c: string) => c.repeat(30);

async function mkUser(email: string, church: string, role: string) {
  const u = (await owner.query("INSERT INTO users(email,display_name,password_hash) VALUES ($1,$1,$2) RETURNING id", [email, await hashPassword(PW)])).rows[0].id;
  const r = (await owner.query("SELECT id FROM roles WHERE church_id=$1 AND code=$2", [church, role])).rows[0].id;
  await owner.query("INSERT INTO memberships(church_id,user_id,role_id) VALUES ($1,$2,$3)", [church, u, r]);
}
async function sess(church: string, email: string) { const t = (await login(church, email, PW)).token; return (await validateSession(church, t))!; }

/** Faux fournisseur : enregistre ce qui part, simule jeton invalide / échec. */
function fake(): PushProvider & { sent: { token: string; msg: PushMessage }[] } {
  const sent: { token: string; msg: PushMessage }[] = [];
  return { name: "fake", sent, async send(token, msg) {
    sent.push({ token, msg });
    if (token.startsWith("x")) return { ok: false, invalidToken: true, error: "UNREGISTERED" };
    if (token.startsWith("f")) return { ok: false, invalidToken: false, error: "UNAVAILABLE" };
    return { ok: true };
  } };
}

beforeAll(async () => {
  const a = new pg.Client({ connectionString: ADMIN_URL }); await a.connect();
  await a.query(`CREATE DATABASE ${DB}`); await a.end();
  await migrate(url);
  owner = new pg.Client({ connectionString: url }); await owner.connect();
  appPool = new pg.Pool({ connectionString: url, max: 4 }); setPool(appPool);
  await owner.query("INSERT INTO permissions VALUES ('church.manage','x'),('members.manage','x'),('content.write','x'),('media.write','x'),('moderation.write','x')");
  for (const slug of ["eg-a", "eg-b"]) {
    const id = (await owner.query("INSERT INTO churches(slug,name) VALUES ($1,$2) RETURNING id", [slug, "Église " + slug])).rows[0].id;
    slug === "eg-a" ? (A = id) : (B = id);
    await owner.query("INSERT INTO church_settings(church_id) VALUES ($1)", [id]);
    const defs: [string, string[]][] = [["church_admin", ["church.manage", "members.manage", "content.write", "media.write", "moderation.write"]], ["member", []]];
    for (const [code, perms] of defs) {
      const rid = (await owner.query("INSERT INTO roles(church_id,code,label) VALUES ($1,$2,$2) RETURNING id", [id, code])).rows[0].id;
      for (const p of perms) await owner.query("INSERT INTO role_permissions VALUES ($1,$2,$3)", [id, rid, p]);
    }
  }
  await mkUser("admin@a.test", A, "church_admin"); await mkUser("m1@a.test", A, "member"); await mkUser("m2@a.test", A, "member");
  await mkUser("m3@a.test", A, "member"); await mkUser("admin@b.test", B, "church_admin");
  admin = await sess(A, "admin@a.test"); m1 = await sess(A, "m1@a.test"); m2 = await sess(A, "m2@a.test"); m3 = await sess(A, "m3@a.test"); adminB = await sess(B, "admin@b.test");
  eventId = (await owner.query("INSERT INTO events(church_id,title,starts_at,status) VALUES ($1,'Retraite', now() + interval '3 days','published') RETURNING id", [A])).rows[0].id;
  await owner.query("INSERT INTO event_registrations(church_id,event_id,user_id) VALUES ($1,$2,$3)", [A, eventId, m2.userId]);
});
afterAll(async () => {
  setPushProvider(undefined);
  await appPool?.end(); await owner?.end();
  const a = new pg.Client({ connectionString: ADMIN_URL }); await a.connect(); await a.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`); await a.end();
});

describe("appareils et préférences", () => {
  it("enregistre un appareil, valide le jeton, et transfère un appareil partagé au dernier membre", async () => {
    await expect(registerDevice(m1, { platform: "android", token: "court" })).rejects.toMatchObject({ status: 400 });
    await expect(registerDevice(m1, { platform: "android", token: tok("a"), extra: 1 })).rejects.toMatchObject({ status: 400 });
    await registerDevice(m1, { platform: "android", token: tok("a"), locale: "fr" });
    expect(await myDevices(m1)).toHaveLength(1);
    await registerDevice(m2, { platform: "android", token: tok("a"), locale: "fr" });   // même appareil, autre membre
    expect(await myDevices(m1)).toHaveLength(0);
    expect(await myDevices(m2)).toHaveLength(1);
    await registerDevice(m1, { platform: "android", token: tok("a"), locale: "fr" });
  });
  it("un membre ne retire que ses propres appareils", async () => {
    const d = await registerDevice(m2, { platform: "ios", token: tok("b"), locale: "ht" });
    await expect(removeDevice(m1, d.id)).rejects.toMatchObject({ status: 404 });
    await removeDevice(m2, d.id);
    expect(await myDevices(m2)).toHaveLength(0);
  });
  it("préférences : tout est activé par défaut, désabonnement par catégorie", async () => {
    expect(await getPreferences(m1)).toEqual({ announcements: true, live: true, events: true, daily: true });
    expect(await setPreferences(m1, { events: false })).toMatchObject({ events: false, live: true });
    await expect(setPreferences(m1, { inconnue: true })).rejects.toMatchObject({ status: 400 });
  });
});

describe("campagnes", () => {
  it("réservées à content.write ; public cohérent ; événement de la même église", async () => {
    const ok = { category: "announcements", title: "Culte", body: "Culte dimanche 9 h." };
    await expect(createCampaign(m1, ok)).rejects.toMatchObject({ status: 403 });
    await expect(listCampaigns(m1)).rejects.toMatchObject({ status: 403 });
    await expect(createCampaign(admin, { ...ok, audience: "event" })).rejects.toMatchObject({ status: 400 });
    await expect(createCampaign(admin, { ...ok, audience: "all", language: "fr" })).rejects.toMatchObject({ status: 400 });
    await expect(createCampaign(admin, { ...ok, body: "x".repeat(241) })).rejects.toMatchObject({ status: 400 });
    await expect(createCampaign(admin, { ...ok, audience: "event", eventId })).resolves.toBeTruthy();
    await expect(createCampaign(adminB, { ...ok, audience: "event", eventId })).rejects.toMatchObject({ status: 404 });   // événement d'une autre église
    await expect(createCampaign(admin, { ...ok, scheduledAt: "2020-01-01T00:00:00Z" })).rejects.toMatchObject({ status: 400 });
  });

  it("sans fournisseur : boîte in-app alimentée, aucun envoi simulé, statut honnête", async () => {
    setPushProvider(null);
    const c = await createCampaign(admin, { category: "announcements", title: "Bienvenue", body: "Bienvenue dans l'app.", sendNow: true });
    expect(c).toMatchObject({ status: "sent", recipients: 0, pushStatus: "no_provider" });
    expect((await myInbox(m1)).map((x: { title: string }) => x.title)).toContain("Bienvenue");
    await expect(sendCampaign(admin, c.id)).rejects.toMatchObject({ status: 409 });   // pas de double envoi
  });

  it("avec fournisseur : respecte préférences et public, journalise, révoque les jetons invalides", async () => {
    const p = fake(); setPushProvider(p);
    await registerDevice(m2, { platform: "android", token: tok("c") });
    await registerDevice(m3, { platform: "android", token: "x" + tok("d") });   // jeton invalide côté fournisseur
    await registerDevice(m3, { platform: "ios", token: "f" + tok("e") });       // échec temporaire
    // Église B : un appareil qui ne doit JAMAIS recevoir un message de l'église A
    await owner.query("INSERT INTO notification_devices(church_id,user_id,platform,token) SELECT $1, user_id, 'android', $2 FROM memberships WHERE church_id=$1 LIMIT 1", [B, tok("z")]);

    const c = await createCampaign(admin, { category: "events", title: "Rappel", body: "N'oubliez pas la retraite.", sendNow: true });
    // m1 s'est désabonné de « events » : exclus. Restent m2 (2 appareils : a transféré à m1 → non) et m3.
    const tokens = p.sent.map((s) => s.token).sort();
    expect(tokens).toEqual([tok("c"), "f" + tok("e"), "x" + tok("d")].sort());
    expect(c).toMatchObject({ status: "sent", recipients: 3, delivered: 1, failed: 1, invalidTokens: 1, pushStatus: "fake" });
    expect(tokens).not.toContain(tok("z"));
    // Jeton invalide révoqué, jamais ré-essayé
    expect((await owner.query("SELECT count(*)::int n FROM notification_devices WHERE invalidated_at IS NOT NULL")).rows[0].n).toBe(1);
    const again = fake(); setPushProvider(again);
    await createCampaign(admin, { category: "events", title: "Bis", body: "Deuxième.", sendNow: true });
    expect(again.sent.map((s) => s.token)).not.toContain("x" + tok("d"));
    // Charge utile : texte public + catégorie uniquement
    expect(p.sent[0]!.msg.data).toEqual({ category: "events", campaignId: c.id });
    expect((await owner.query("SELECT count(*)::int n FROM notification_deliveries WHERE campaign_id=$1", [c.id])).rows[0].n).toBe(3);
  });

  it("public « inscrits à l'événement » et « langue »", async () => {
    const p = fake(); setPushProvider(p);
    await createCampaign(admin, { category: "announcements", title: "Retraite", body: "Départ à 8 h.", audience: "event", eventId, sendNow: true });
    expect(p.sent.map((s) => s.token)).toEqual([tok("c")]);               // seul m2 est inscrit
    expect((await myInbox(m2)).some((x: { title: string }) => x.title === "Retraite")).toBe(true);
    expect((await myInbox(m1)).some((x: { title: string }) => x.title === "Retraite")).toBe(false);
    const p2 = fake(); setPushProvider(p2);
    await registerDevice(m1, { platform: "android", token: tok("a"), locale: "ht" });
    await createCampaign(admin, { category: "announcements", title: "Mesaj", body: "Bonjou.", audience: "language", language: "ht", sendNow: true });
    expect(p2.sent.map((s) => s.token)).toEqual([tok("a")]);
  });

  it("programmation : envoyée par la tâche planifiée, annulable avant l'heure, isolée par église", async () => {
    const p = fake(); setPushProvider(p);
    const soon = new Date(Date.now() + 5000).toISOString();
    const c = await createCampaign(admin, { category: "daily", title: "Parole", body: "Verset du jour.", scheduledAt: soon });
    const cancelled = await createCampaign(admin, { category: "daily", title: "Annulée", body: "Non.", scheduledAt: soon });
    await cancelCampaign(admin, cancelled.id);
    await expect(cancelCampaign(admin, cancelled.id)).rejects.toMatchObject({ status: 409 });
    expect(await runDueCampaigns(A)).toEqual({ sent: 0 });                 // pas encore l'heure
    await owner.query("UPDATE notification_campaigns SET scheduled_at = now() - interval '1 minute' WHERE status = 'scheduled'");
    expect(await runDueCampaigns(A)).toEqual({ sent: 1 });
    expect(await runDueCampaigns(A)).toEqual({ sent: 0 });                 // idempotent
    expect((await owner.query("SELECT status FROM notification_campaigns WHERE id=$1", [c.id])).rows[0].status).toBe("sent");
    // L'administrateur de B ne voit ni n'envoie la campagne de A
    expect(await listCampaigns(adminB)).toEqual([]);
    await expect(sendCampaign(adminB, c.id)).rejects.toMatchObject({ status: 409 });
  });
});

describe("tâches planifiées", () => {
  it("exigent CRON_SECRET (≥ 16 caractères) en Bearer", async () => {
    delete process.env.CRON_SECRET;
    expect(() => assertCronAuth(new Request("http://x"))).toThrowError(/CRON_SECRET/);
    process.env.CRON_SECRET = "secret-de-test-assez-long";
    expect(() => assertCronAuth(new Request("http://x", { headers: { authorization: "Bearer mauvais" } }))).toThrowError(/Non autorisé/);
    expect(() => assertCronAuth(new Request("http://x"))).toThrowError(/Non autorisé/);
    expect(() => assertCronAuth(new Request("http://x", { headers: { authorization: "Bearer secret-de-test-assez-long" } }))).not.toThrow();
  });
  it("runJobs applique la rétention (demandes, chat, journal d'envoi)", async () => {
    await owner.query("UPDATE notification_deliveries SET created_at = now() - interval '91 days'");
    const r = await runJobs(A);
    expect(r.deliveriesPurged).toBeGreaterThan(0);
    expect(r).toMatchObject({ requestsPurged: { prayer: 0, pastoral: 0 }, campaigns: { sent: 0 } });
  });
});

describe("fournisseur FCM (sans réseau : fetch simulé)", () => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const sa = JSON.stringify({ project_id: "proj-test", client_email: "svc@proj-test.iam.gserviceaccount.com", private_key: privateKey.export({ type: "pkcs8", format: "pem" }) });
  it("construit la requête FCM v1 et classe les erreurs", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    let fcmStatus = 200;
    const f = (async (u: string, init: RequestInit) => {
      calls.push({ url: u, init });
      if (u.includes("oauth2")) return new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 }), { status: 200 });
      return fcmStatus === 200 ? new Response("{}", { status: 200 }) : new Response(JSON.stringify({ error: { status: fcmStatus === 404 ? "UNREGISTERED" : "UNAVAILABLE" } }), { status: fcmStatus });
    }) as unknown as typeof fetch;
    const p = fcmProvider(sa, f);
    expect(await p.send("jeton", { title: "T", body: "B", data: { category: "live" } })).toEqual({ ok: true });
    const send = calls.find((c) => c.url.includes("fcm.googleapis.com"))!;
    expect(send.url).toContain("/v1/projects/proj-test/messages:send");
    expect(JSON.parse(send.init.body as string)).toEqual({ message: { token: "jeton", notification: { title: "T", body: "B" }, data: { category: "live" } } });
    fcmStatus = 404;
    expect(await p.send("jeton", { title: "T", body: "B", data: {} })).toMatchObject({ ok: false, invalidToken: true });
    fcmStatus = 503;
    expect(await p.send("jeton", { title: "T", body: "B", data: {} })).toMatchObject({ ok: false, invalidToken: false });
    expect(calls.filter((c) => c.url.includes("oauth2"))).toHaveLength(1);   // jeton d'accès mis en cache
  });
  it("refuse un compte de service incomplet", () => { expect(() => fcmProvider(JSON.stringify({ project_id: "x" }))).toThrow(); });
});

describe("appareils de l'application web (Web Push)", () => {
  const sub = (id: string) => JSON.stringify({ endpoint: `https://fcm.googleapis.com/fcm/send/${id}`, keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) } });
  it("enregistre un abonnement valide sous sa forme canonique et refuse les adresses hors navigateurs", async () => {
    await expect(registerDevice(m1, { platform: "web", token: JSON.stringify({ endpoint: "https://evil.example/x", keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) } }) })).rejects.toMatchObject({ status: 400 });
    await expect(registerDevice(m1, { platform: "web", token: "jeton-quelconque-xxxxxxxxxxxxxxxx" })).rejects.toMatchObject({ status: 400 });
    await expect(registerDevice(m1, { platform: "android", token: sub("zzz") })).rejects.toMatchObject({ status: 400 });   // un abonnement web n'est pas un jeton Android
    const d = await registerDevice(m1, { platform: "web", token: sub("w1").replace(/^\{/, '{"expirationTime":null,') });
    expect(d).toMatchObject({ platform: "web" });
    const row = (await owner.query("SELECT token FROM notification_devices WHERE id=$1", [d.id])).rows[0];
    expect(row.token).toBe(sub("w1"));
  });
  it("une campagne atteint l'abonnement web et l'abonnement expiré (410) est révoqué", async () => {
    const calls: string[] = [];
    const web: PushProvider = { name: "web", async send(t) { calls.push(t); return t.includes("gone") ? { ok: false, invalidToken: true, error: "HTTP_410" } : { ok: true }; } };
    setPushProvider(web);
    await registerDevice(m2, { platform: "web", token: sub("ok2") });
    await registerDevice(m3, { platform: "web", token: sub("gone") });
    const c = await createCampaign(admin, { category: "announcements", title: "Bienvenue", body: "Merci de votre visite.", sendNow: true });
    expect(calls).toEqual(expect.arrayContaining([sub("ok2"), sub("gone")]));
    expect(c).toMatchObject({ status: "sent", pushStatus: "web" });
    expect((await owner.query("SELECT invalidated_at IS NOT NULL AS inv FROM notification_devices WHERE token=$1", [sub("gone")])).rows[0].inv).toBe(true);
  });
});

describe("effacement de compte", () => {
  it("supprime appareils et préférences du membre", async () => {
    await owner.query("INSERT INTO deletion_requests(church_id,user_id) VALUES ($1,$2)", [A, m3.userId]);
    const id = (await owner.query("SELECT id FROM deletion_requests WHERE user_id=$1", [m3.userId])).rows[0].id;
    await processDeletion(admin, id, "process");
    expect((await owner.query("SELECT count(*)::int n FROM notification_devices WHERE user_id=$1", [m3.userId])).rows[0].n).toBe(0);
  });
});

describe("clés des notifications web créées par le serveur", () => {
  const env = { CRON_SECRET: "secret-de-test-0123456789", VERCEL_PROJECT_PRODUCTION_URL: "eglise.example" };

  it("une paire par église, stable, clé privée illisible dans la base", async () => {
    const [one, two] = await Promise.all([vapidFor(A, env), vapidFor(A, env)]);          // deux premières demandes en même temps
    expect(one).toEqual(two);
    expect(one!.subject).toBe("https://eglise.example");
    expect(await vapidFor(A, env)).toEqual(one);
    expect((await vapidFor(B, env))!.publicKey).not.toBe(one!.publicKey);
    const row = (await owner.query("SELECT private_key_enc FROM push_keys WHERE church_id = $1", [A])).rows[0];
    expect(row.private_key_enc).not.toContain(one!.privateKey);
  });

  it("secret changé : nouvelle paire ; sans secret : rien ; les variables d'environnement passent d'abord", async () => {
    const before = await vapidFor(A, env);
    const after = await vapidFor(A, { ...env, CRON_SECRET: "un-autre-secret-0123456789" });
    expect(after!.publicKey).not.toBe(before!.publicKey);
    expect(await vapidFor(A, { VERCEL_PROJECT_PRODUCTION_URL: "eglise.example" })).toBeNull();
    expect((await vapidFor(A, { ...env, VAPID_PUBLIC_KEY: "a", VAPID_PRIVATE_KEY: "b" }))!.publicKey).toBe("a");
  });
});
