import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHmac, timingSafeEqual } from "node:crypto";
import pg from "pg";
import { migrate } from "../../../database/migrate.mjs";
import { setPool } from "@/lib/db";
import { hashPassword } from "@/lib/password";
import { login, validateSession, type SessionInfo } from "@/lib/auth";
import { createOrder, createPaymentMethod, createProduct, declareOrderPayment, listPaymentMethods } from "@/lib/shop";
import { declareDonation, listTransactions, verifyTransaction } from "@/lib/payments";
import { applyProviderNotification, expirePendingOnline, startOnlineCheckout } from "@/lib/online-payments";
import { registerPaymentProvider, unregisterPaymentProvider, availableProviders, type PaymentProvider, type ProviderStatus } from "@/lib/payment-providers";
import { runJobs } from "@/lib/jobs";
import { POST as webhookRoute } from "@/app/api/payments/webhook/[provider]/route";

const ADMIN_URL = process.env.TEST_ADMIN_URL ?? "postgres://postgres@localhost:5433/postgres";
const DB = `jctv_onl_${process.pid}`;
const url = ADMIN_URL.replace(/\/[^/]*$/, `/${DB}`);
const PW = "motdepasse-solide-1";
const SECRET = "secret-de-test-du-faux-fournisseur";
let owner: pg.Client, appPool: pg.Pool, A: string;
let treasurer: SessionInfo, member: SessionInfo;

/** Faux fournisseur de TEST (jamais utilisé hors des tests) : signature HMAC + états contrôlés par le test. */
const remote = new Map<string, ProviderStatus>();
let counter = 0;
const fake: PaymentProvider = {
  id: "fakepay",
  async createCheckout(req) { const ref = `ref_${++counter}`; remote.set(ref, { state: "pending", amountCents: req.amountCents, currency: req.currency }); return { providerRef: ref, redirectUrl: `https://pay.example.test/${ref}` }; },
  verifyWebhook(raw, headers) {
    const sig = Buffer.from(headers.get("x-signature") ?? "", "hex"); const want = createHmac("sha256", SECRET).update(raw).digest();
    if (sig.length !== want.length || !timingSafeEqual(sig, want)) throw new Error("signature");
    const j = JSON.parse(raw) as { id: string; ref: string; state: "succeeded" | "failed" | "refunded" | "pending" };
    return { eventId: j.id, providerRef: j.ref, state: j.state };
  },
  async fetchStatus(ref) { const s = remote.get(ref); if (!s) throw new Error("inconnu"); return s; },
};
const body = (id: string, ref: string, state: string) => JSON.stringify({ id, ref, state });
const signed = (raw: string) => new Headers({ "x-signature": createHmac("sha256", SECRET).update(raw).digest("hex") });
const notify = (id: string, ref: string, state: "succeeded" | "failed" | "refunded" | "pending") => { const raw = body(id, ref, state); return applyProviderNotification(A, "fakepay", raw, signed(raw)); };
const row = async (sql: string, p: unknown[] = []) => (await owner.query(sql, p)).rows[0];
let cir = "", online = "", manual = "";
const client = { fulfillment: "pickup" as const, contactName: "Marie", contactPhone: "+509 0000 0000" };

async function mkUser(email: string, role: string) {
  const u = (await owner.query("INSERT INTO users(email,display_name,password_hash) VALUES ($1,$1,$2) RETURNING id", [email, await hashPassword(PW)])).rows[0].id;
  const r = (await owner.query("SELECT id FROM roles WHERE church_id=$1 AND code=$2", [A, role])).rows[0].id;
  await owner.query("INSERT INTO memberships(church_id,user_id,role_id) VALUES ($1,$2,$3)", [A, u, r]);
}
const sess = async (email: string) => (await validateSession(A, (await login(A, email, PW)).token))!;
const newOrder = async (qty = 1) => (await createOrder(member, { items: [{ productId: cir, quantity: qty }], ...client })).id as string;

beforeAll(async () => {
  const a = new pg.Client({ connectionString: ADMIN_URL }); await a.connect(); await a.query(`CREATE DATABASE ${DB}`); await a.end();
  await migrate(url);
  owner = new pg.Client({ connectionString: url }); await owner.connect();
  appPool = new pg.Pool({ connectionString: url, max: 6 }); setPool(appPool);
  await owner.query("INSERT INTO permissions VALUES ('finance.read','x')");
  A = (await owner.query("INSERT INTO churches(slug,name) VALUES ('eg-a','Église A') RETURNING id")).rows[0].id;
  await owner.query("INSERT INTO church_settings(church_id) VALUES ($1)", [A]);
  for (const [code, perms] of [["treasurer", ["finance.read", "payments.verify", "shop.write"]], ["member", []]] as [string, string[]][]) {
    const rid = (await owner.query("INSERT INTO roles(church_id,code,label) VALUES ($1,$2,$2) RETURNING id", [A, code])).rows[0].id;
    for (const p of perms) await owner.query("INSERT INTO role_permissions VALUES ($1,$2,$3)", [A, rid, p]);
  }
  await mkUser("tres@a.test", "treasurer"); await mkUser("membre@a.test", "member");
  treasurer = await sess("tres@a.test"); member = await sess("membre@a.test");
  process.env.CHURCH_SLUG = "eg-a";
});
afterAll(async () => {
  unregisterPaymentProvider("fakepay");
  await appPool?.end(); await owner?.end();
  const a = new pg.Client({ connectionString: ADMIN_URL }); await a.connect(); await a.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`); await a.end();
});

describe("aucun fournisseur actif par défaut", () => {
  it("la liste est vide et un moyen « en ligne » est refusé", async () => {
    expect(availableProviders()).toEqual([]);
    await expect(createPaymentMethod(treasurer, { code: "other", label: "En ligne", provider: "fakepay" })).rejects.toMatchObject({ status: 400 });
    cir = (await createProduct(treasurer, { name: "Cierge", priceCents: 50000, currency: "HTG", stock: 50, status: "published" })).id;
    manual = (await createPaymentMethod(treasurer, { code: "cash", label: "Espèces" })).id;
  });
  it("une notification pour un fournisseur inconnu : 404, rien n'est écrit", async () => {
    const r = await webhookRoute(new Request("http://x/api/payments/webhook/fakepay", { method: "POST", body: "{}" }), { params: Promise.resolve({ provider: "fakepay" }) });
    expect(r.status).toBe(404);
    expect((await row("SELECT count(*)::int n FROM provider_webhook_events")).n).toBe(0);
  });
});

describe("paiement en ligne avec un fournisseur de test", () => {
  it("activation : moyen en ligne créé, visible avec son type, et non utilisable pour une déclaration manuelle", async () => {
    registerPaymentProvider(fake);
    expect(availableProviders()).toEqual(["fakepay"]);
    online = (await createPaymentMethod(treasurer, { code: "other", label: "Carte / en ligne", provider: "fakepay" })).id;
    expect((await listPaymentMethods(member)).find((m) => m.id === online)).toMatchObject({ kind: "online" });
    const o = await newOrder();
    await expect(declareOrderPayment(member, o, { methodId: online, payerReference: "X" })).rejects.toMatchObject({ status: 400 });
    await expect(declareDonation(member, { amountCents: 100, currency: "HTG", methodId: online, payerReference: "X" })).rejects.toMatchObject({ status: 400 });
    await expect(startOnlineCheckout(member, { target: "order", orderId: o, methodId: manual })).rejects.toMatchObject({ status: 400 });   // moyen manuel ≠ en ligne
  });

  let oid = "", ref = "", tid = "";
  it("démarrage : transaction « en cours », page de paiement https, commande NON payée", async () => {
    oid = await newOrder(2);
    const r = await startOnlineCheckout(member, { target: "order", orderId: oid, methodId: online });
    tid = r.transactionId; expect(r.redirectUrl).toMatch(/^https:\/\/pay\.example\.test\/ref_/);
    const t = await row("SELECT status, provider, provider_ref, amount_cents FROM payment_transactions WHERE id=$1", [tid]);
    ref = t.provider_ref; expect(t).toMatchObject({ status: "pending", provider: "fakepay", amount_cents: 100000 });
    expect((await row("SELECT status FROM orders WHERE id=$1", [oid])).status).toBe("pending_payment");
    await expect(startOnlineCheckout(member, { target: "order", orderId: oid, methodId: online })).rejects.toMatchObject({ status: 409 });   // déjà en cours
    await expect(startOnlineCheckout(treasurer, { target: "order", orderId: oid, methodId: online })).rejects.toMatchObject({ status: 404 });  // pas sa commande
  });
  it("signature invalide : 400 générique, aucun effet", async () => {
    const raw = body("evt_bad", ref, "succeeded");
    await expect(applyProviderNotification(A, "fakepay", raw, new Headers({ "x-signature": "00".repeat(32) }))).rejects.toMatchObject({ status: 400, message: "Notification invalide." });
    await expect(applyProviderNotification(A, "fakepay", raw, new Headers())).rejects.toMatchObject({ status: 400 });
    expect((await row("SELECT status FROM payment_transactions WHERE id=$1", [tid])).status).toBe("pending");
    expect((await row("SELECT count(*)::int n FROM provider_webhook_events")).n).toBe(0);
  });
  it("notification authentique mais le fournisseur ne confirme pas : rien n'est payé (re-vérification directe)", async () => {
    expect(await notify("evt_spoof", ref, "succeeded")).toEqual({ outcome: "ignored" });   // le fournisseur répond « pending »
    expect((await row("SELECT status FROM orders WHERE id=$1", [oid])).status).toBe("pending_payment");
    expect((await row("SELECT status FROM payment_transactions WHERE id=$1", [tid])).status).toBe("pending");
  });
  it("confirmation : transaction confirmée, commande payée, événements tracés", async () => {
    remote.set(ref, { state: "succeeded", amountCents: 100000, currency: "HTG" });
    expect(await notify("evt_ok", ref, "succeeded")).toEqual({ outcome: "applied" });
    expect((await row("SELECT status FROM orders WHERE id=$1", [oid])).status).toBe("paid");
    expect((await row("SELECT status, verified_by FROM payment_transactions WHERE id=$1", [tid]))).toMatchObject({ status: "confirmed", verified_by: null });
    expect((await owner.query("SELECT event FROM payment_events WHERE transaction_id=$1 ORDER BY id", [tid])).rows.map((r) => r.event)).toEqual(["checkout_started", "provider_confirmed"]);
  });
  it("rejeu du même événement : idempotent (aucun double effet) ; le contenu brut n'est pas conservé", async () => {
    expect(await notify("evt_ok", ref, "succeeded")).toEqual({ outcome: "duplicate" });
    expect((await row("SELECT count(*)::int n FROM provider_webhook_events WHERE event_id='evt_ok'")).n).toBe(1);
    const e = await row("SELECT * FROM provider_webhook_events WHERE event_id='evt_ok'");
    expect(Object.keys(e)).not.toContain("payload"); expect(e.payload_sha256).toMatch(/^[0-9a-f]{64}$/);
    // un nouvel événement « succeeded » sur une transaction déjà confirmée ne change rien
    expect(await notify("evt_ok2", ref, "succeeded")).toEqual({ outcome: "ignored" });
    expect((await owner.query("SELECT count(*)::int n FROM payment_events WHERE transaction_id=$1 AND event='provider_confirmed'", [tid])).rows[0].n).toBe(1);
  });
  it("route HTTP : signature vérifiée sur le corps brut, réponse sans détail", async () => {
    const raw = body("evt_http", ref, "succeeded");
    const bad = await webhookRoute(new Request("http://x/api/payments/webhook/fakepay", { method: "POST", body: raw, headers: { "x-signature": "00" } }), { params: Promise.resolve({ provider: "fakepay" }) });
    expect(bad.status).toBe(400); expect(await bad.json()).toEqual({ error: "Notification invalide." });
    const ok = await webhookRoute(new Request("http://x/api/payments/webhook/fakepay", { method: "POST", body: raw, headers: { "x-signature": signed(raw).get("x-signature")! } }), { params: Promise.resolve({ provider: "fakepay" }) });
    expect(ok.status).toBe(200); expect(ok.headers.get("cache-control")).toBe("no-store");
  });
  it("événement pour une transaction inconnue : enregistré, sans effet", async () => {
    expect(await notify("evt_unknown", "ref_inexistante", "succeeded")).toEqual({ outcome: "unknown_transaction" });
  });
  it("montant différent chez le fournisseur : jamais « payé », examen humain requis, puis validation manuelle possible", async () => {
    const o = await newOrder(); const r = await startOnlineCheckout(member, { target: "order", orderId: o, methodId: online });
    const t = await row("SELECT provider_ref FROM payment_transactions WHERE id=$1", [r.transactionId]);
    remote.set(t.provider_ref, { state: "succeeded", amountCents: 100, currency: "HTG" });
    expect(await notify("evt_mm", t.provider_ref, "succeeded")).toEqual({ outcome: "mismatch" });
    expect(await row("SELECT status, needs_review FROM payment_transactions WHERE id=$1", [r.transactionId])).toMatchObject({ status: "to_verify", needs_review: true });
    expect((await row("SELECT status FROM orders WHERE id=$1", [o])).status).toBe("payment_to_verify");
    expect((await listTransactions(treasurer, { status: "to_verify" })).some((x) => x.id === r.transactionId)).toBe(true);
    await verifyTransaction(treasurer, r.transactionId, { decision: "reject", reason: "Montant reçu incorrect" });
    expect((await row("SELECT status FROM orders WHERE id=$1", [o])).status).toBe("pending_payment");
  });
  it("échec côté fournisseur : transaction « échouée », la commande reste payable ; nouvelle tentative possible", async () => {
    const o = await newOrder(); const r = await startOnlineCheckout(member, { target: "order", orderId: o, methodId: online });
    const ref2 = (await row("SELECT provider_ref FROM payment_transactions WHERE id=$1", [r.transactionId])).provider_ref;
    remote.set(ref2, { state: "failed", amountCents: 50000, currency: "HTG" });
    expect(await notify("evt_fail", ref2, "failed")).toEqual({ outcome: "applied" });
    expect((await row("SELECT status FROM payment_transactions WHERE id=$1", [r.transactionId])).status).toBe("failed");
    expect((await row("SELECT status FROM orders WHERE id=$1", [o])).status).toBe("pending_payment");
    await expect(startOnlineCheckout(member, { target: "order", orderId: o, methodId: online })).resolves.toBeDefined();
  });
  it("remboursement annoncé et confirmé par le fournisseur : commande annulée, stock restitué", async () => {
    const before = (await row("SELECT stock FROM products WHERE id=$1", [cir])).stock;
    remote.set(ref, { state: "refunded", amountCents: 100000, currency: "HTG" });
    expect(await notify("evt_rf", ref, "refunded")).toEqual({ outcome: "applied" });
    expect((await row("SELECT status FROM orders WHERE id=$1", [oid])).status).toBe("cancelled");
    expect((await row("SELECT stock FROM products WHERE id=$1", [cir])).stock).toBe(before + 2);
    expect((await row("SELECT status FROM payment_transactions WHERE id=$1", [tid])).status).toBe("refunded");
  });
  it("don en ligne : confirmé seulement par la notification vérifiée", async () => {
    const r = await startOnlineCheckout(member, { target: "donation", methodId: online, donation: { amountCents: 250000, currency: "HTG", fund: "denier", note: "" } });
    const t = await row("SELECT provider_ref, donation_id FROM payment_transactions WHERE id=$1", [r.transactionId]);
    expect((await row("SELECT status FROM donations WHERE id=$1", [t.donation_id])).status).toBe("to_verify");
    remote.set(t.provider_ref, { state: "succeeded", amountCents: 250000, currency: "HTG" });
    await notify("evt_don", t.provider_ref, "succeeded");
    expect((await row("SELECT status FROM donations WHERE id=$1", [t.donation_id])).status).toBe("confirmed");
  });
  it("le fournisseur en panne à la création : transaction « échouée », erreur 502 générique, don non retenu", async () => {
    const real = fake.createCheckout;
    fake.createCheckout = async () => { throw new Error("secret interne du fournisseur"); };
    try {
      await expect(startOnlineCheckout(member, { target: "donation", methodId: online, donation: { amountCents: 100, currency: "HTG", fund: "general", note: "" } })).rejects.toMatchObject({ status: 502, message: expect.not.stringContaining("secret") });
    } finally { fake.createCheckout = real; }
    expect((await row("SELECT status FROM payment_transactions ORDER BY created_at DESC LIMIT 1")).status).toBe("failed");
    expect((await row("SELECT status FROM donations ORDER BY created_at DESC LIMIT 1")).status).toBe("rejected");
  });
  it("vérification impossible auprès du fournisseur : 502 et l'événement n'est PAS marqué traité (le fournisseur réessaiera)", async () => {
    const o = await newOrder(); const r = await startOnlineCheckout(member, { target: "order", orderId: o, methodId: online });
    const ref3 = (await row("SELECT provider_ref FROM payment_transactions WHERE id=$1", [r.transactionId])).provider_ref;
    remote.delete(ref3);
    await expect(notify("evt_down", ref3, "succeeded")).rejects.toMatchObject({ status: 502 });
    expect((await row("SELECT count(*)::int n FROM provider_webhook_events WHERE event_id='evt_down'")).n).toBe(0);
  });
  it("expiration : un paiement « en cours » trop ancien expire (tâche planifiée), la commande reste payable", async () => {
    const o = await newOrder(); const r = await startOnlineCheckout(member, { target: "order", orderId: o, methodId: online });
    await owner.query("UPDATE payment_transactions SET created_at = now() - interval '3 hours' WHERE id=$1", [r.transactionId]);
    expect(await expirePendingOnline(A)).toBeGreaterThanOrEqual(1);
    expect((await row("SELECT status FROM payment_transactions WHERE id=$1", [r.transactionId])).status).toBe("expired");
    expect((await row("SELECT status FROM orders WHERE id=$1", [o])).status).toBe("pending_payment");
    expect((await runJobs(A)).onlinePaymentsExpired).toBe(0);
  });
  it("le journal des notifications ne peut être ni modifié ni supprimé par l'application", async () => {
    const c = await appPool.connect();
    try {
      await c.query("BEGIN"); await c.query("SET LOCAL ROLE app_user"); await c.query("SELECT set_config('app.church_id',$1,true)", [A]);
      for (const q of ["DELETE FROM provider_webhook_events", "UPDATE provider_webhook_events SET outcome='applied'"]) {
        await c.query("SAVEPOINT s"); await expect(c.query(q)).rejects.toMatchObject({ code: "42501" }); await c.query("ROLLBACK TO s");
      }
    } finally { await c.query("ROLLBACK").catch(() => undefined); c.release(); }
  });
});
