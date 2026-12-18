import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { migrate } from "../../../database/migrate.mjs";
import { setPool } from "@/lib/db";
import { hashPassword } from "@/lib/password";
import { login, validateSession, type SessionInfo } from "@/lib/auth";
import { processDeletion, requestDeletion, exportMyData } from "@/lib/profile";
import { cancelMyOrder, createOrder, createPaymentMethod, createProduct, declareOrderPayment, listOrders, listPaymentMethods, listProducts, myOrders, updateOrderStatus, updatePaymentMethod, updateProduct } from "@/lib/shop";
import { declareDonation, listTransactions, myDonations, reconciliation, refundTransaction, transactionsCsv, verifyTransaction } from "@/lib/payments";
import { GET as productsRoute } from "@/app/api/shop/products/route";
import { GET as exportRoute } from "@/app/api/admin/payments/export/route";

const ADMIN_URL = process.env.TEST_ADMIN_URL ?? "postgres://postgres@localhost:5433/postgres";
const DB = `jctv_shop_${process.pid}`;
const url = ADMIN_URL.replace(/\/[^/]*$/, `/${DB}`);
const PW = "motdepasse-solide-1";
let owner: pg.Client, appPool: pg.Pool, A: string, B: string;
let admin: SessionInfo, treasurer: SessionInfo, reader: SessionInfo, member: SessionInfo, other: SessionInfo, adminB: SessionInfo, memberToken = "", readerToken = "";

async function mkUser(email: string, church: string, role: string) {
  const u = (await owner.query("INSERT INTO users(email,display_name,password_hash) VALUES ($1,$1,$2) RETURNING id", [email, await hashPassword(PW)])).rows[0].id;
  const r = (await owner.query("SELECT id FROM roles WHERE church_id=$1 AND code=$2", [church, role])).rows[0].id;
  await owner.query("INSERT INTO memberships(church_id,user_id,role_id) VALUES ($1,$2,$3)", [church, u, r]);
}
async function sess(church: string, email: string) {
  const t = (await login(church, email, PW)).token;
  return { token: t, info: (await validateSession(church, t))! };
}
const stock = async (id: string) => (await owner.query("SELECT stock FROM products WHERE id=$1", [id])).rows[0].stock as number | null;
const orderStatus = async (id: string) => (await owner.query("SELECT status FROM orders WHERE id=$1", [id])).rows[0].status as string;
const client = { fulfillment: "pickup" as const, contactName: "Marie", contactPhone: "+509 0000 0000" };

let cir = "", bible = "", mm = "", cash = "";   // produits et moyens de paiement

beforeAll(async () => {
  const a = new pg.Client({ connectionString: ADMIN_URL }); await a.connect();
  await a.query(`CREATE DATABASE ${DB}`); await a.end();
  await migrate(url);
  owner = new pg.Client({ connectionString: url }); await owner.connect();
  appPool = new pg.Pool({ connectionString: url, max: 6 }); setPool(appPool);
  await owner.query("INSERT INTO permissions VALUES ('church.manage','x'),('finance.read','x'),('members.manage','x')");
  for (const slug of ["eg-a", "eg-b"]) {
    const id = (await owner.query("INSERT INTO churches(slug,name) VALUES ($1,$2) RETURNING id", [slug, "Église " + slug])).rows[0].id;
    slug === "eg-a" ? (A = id) : (B = id);
    await owner.query("INSERT INTO church_settings(church_id) VALUES ($1)", [id]);
    const defs: [string, string[]][] = [["church_admin", ["church.manage", "members.manage", "shop.write"]], ["treasurer", ["finance.read", "payments.verify", "shop.write"]], ["auditor", ["finance.read"]], ["member", []]];
    for (const [code, perms] of defs) {
      const rid = (await owner.query("INSERT INTO roles(church_id,code,label) VALUES ($1,$2,$2) RETURNING id", [id, code])).rows[0].id;
      for (const p of perms) await owner.query("INSERT INTO role_permissions VALUES ($1,$2,$3)", [id, rid, p]);
    }
  }
  await mkUser("admin@a.test", A, "church_admin"); await mkUser("tres@a.test", A, "treasurer"); await mkUser("audit@a.test", A, "auditor");
  await mkUser("membre@a.test", A, "member"); await mkUser("autre@a.test", A, "member"); await mkUser("admin@b.test", B, "church_admin");
  admin = (await sess(A, "admin@a.test")).info; treasurer = (await sess(A, "tres@a.test")).info;
  const sr = await sess(A, "audit@a.test"); reader = sr.info; readerToken = sr.token;
  const sm = await sess(A, "membre@a.test"); member = sm.info; memberToken = sm.token;
  process.env.CHURCH_SLUG = "eg-a";
  other = (await sess(A, "autre@a.test")).info; adminB = (await sess(B, "admin@b.test")).info;
});
afterAll(async () => {
  await appPool?.end(); await owner?.end();
  const a = new pg.Client({ connectionString: ADMIN_URL }); await a.connect(); await a.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`); await a.end();
});

describe("migration 0010 : droits attribués aux rôles existants", () => {
  it("les permissions existent", async () => {
    expect((await owner.query("SELECT count(*)::int n FROM permissions WHERE code IN ('shop.write','payments.verify')")).rows[0].n).toBe(2);
  });
});

describe("catalogue et moyens de paiement", () => {
  it("seul le personnel crée ; devise et image https validées", async () => {
    await expect(createProduct(member, { name: "X", priceCents: 100, currency: "HTG" })).rejects.toMatchObject({ status: 403 });
    await expect(createProduct(admin, { name: "X", priceCents: 100, currency: "htg" })).rejects.toMatchObject({ status: 400 });
    await expect(createProduct(admin, { name: "X", priceCents: 100, currency: "HTG", imageUrl: "http://x.test/a.png" })).rejects.toMatchObject({ status: 400 });
    await expect(createProduct(admin, { name: "X", priceCents: -1, currency: "HTG" })).rejects.toMatchObject({ status: 400 });
    cir = (await createProduct(admin, { name: "Cierge pascal", priceCents: 50000, currency: "HTG", stock: 3, status: "published", category: "Cierges" })).id;
    bible = (await createProduct(admin, { name: "Bible", priceCents: 1500, currency: "USD", stock: null, status: "published" })).id;
    await createProduct(admin, { name: "Brouillon", priceCents: 100, currency: "HTG", status: "draft" });
  });
  it("les membres voient les produits publiés sans stock exact ; le personnel voit tout", async () => {
    const m = await listProducts(member);
    expect(m.map((p) => p.name).sort()).toEqual(["Bible", "Cierge pascal"]);
    expect(m[0]).not.toHaveProperty("stock"); expect(m.every((p) => "available" in p)).toBe(true);
    expect((await listProducts(admin, { all: true })).length).toBe(3);
    expect((await listProducts(member, { all: true })).length).toBe(2);   // « all » ignoré sans shop.write
  });
  it("modification d'un produit ; patch vide refusé", async () => {
    expect((await updateProduct(admin, cir, { priceCents: 55000 })).priceCents).toBe(55000);
    await expect(updateProduct(admin, cir, {})).rejects.toMatchObject({ status: 400 });
    await expect(updateProduct(admin, "pas-un-uuid", { priceCents: 1 })).rejects.toMatchObject({ status: 404 });
    await updateProduct(admin, cir, { priceCents: 50000 });
  });
  it("moyens de paiement : seul payments.verify les gère ; les membres ne voient que les actifs", async () => {
    await expect(createPaymentMethod(admin, { code: "moncash", label: "MonCash" })).rejects.toMatchObject({ status: 403 });
    mm = (await createPaymentMethod(treasurer, { code: "moncash", label: "MonCash", instructions: "Envoyer au 0000-0000" })).id;
    cash = (await createPaymentMethod(treasurer, { code: "cash", label: "Espèces au bureau" })).id;
    const off = (await createPaymentMethod(treasurer, { code: "other", label: "Inactif", enabled: false })).id;
    expect((await listPaymentMethods(member)).map((m) => m.label).sort()).toEqual(["Espèces au bureau", "MonCash"]);
    expect((await listPaymentMethods(treasurer, true)).length).toBe(3);
    await updatePaymentMethod(treasurer, off, { enabled: true });
    expect((await listPaymentMethods(member)).length).toBe(3);
  });
});

describe("commandes et stock", () => {
  it("la commande calcule le total côté serveur et décrémente le stock", async () => {
    const o = await createOrder(member, { items: [{ productId: cir, quantity: 2 }, { productId: cir, quantity: 0 + 1 }].slice(0, 1), ...client });
    expect(o).toMatchObject({ status: "pending_payment", totalCents: 100000, currency: "HTG" });
    expect(o.items[0]).toMatchObject({ name: "Cierge pascal", unitPriceCents: 50000, quantity: 2 });
    expect(await stock(cir)).toBe(1);
  });
  it("refus : stock insuffisant, devises mélangées, produit brouillon, contact manquant, livraison sans adresse", async () => {
    await expect(createOrder(member, { items: [{ productId: cir, quantity: 2 }], ...client })).rejects.toMatchObject({ status: 409 });
    await expect(createOrder(member, { items: [{ productId: cir, quantity: 1 }, { productId: bible, quantity: 1 }], ...client })).rejects.toMatchObject({ status: 409 });
    const draft = (await owner.query("SELECT id FROM products WHERE name='Brouillon'")).rows[0].id;
    await expect(createOrder(member, { items: [{ productId: draft, quantity: 1 }], ...client })).rejects.toMatchObject({ status: 409 });
    await expect(createOrder(member, { items: [{ productId: bible, quantity: 1 }], fulfillment: "pickup" })).rejects.toMatchObject({ status: 400 });
    await expect(createOrder(member, { items: [{ productId: bible, quantity: 1 }], ...client, fulfillment: "delivery" })).rejects.toMatchObject({ status: 400 });
    await expect(createOrder(member, { items: [], ...client })).rejects.toMatchObject({ status: 400 });
    expect(await stock(cir)).toBe(1);   // rien n'a été retiré par les refus
  });
  it("deux commandes simultanées sur le dernier exemplaire : une seule réussit, le stock ne devient jamais négatif", async () => {
    const r = await Promise.allSettled([createOrder(member, { items: [{ productId: cir, quantity: 1 }], ...client }), createOrder(other, { items: [{ productId: cir, quantity: 1 }], ...client })]);
    expect(r.filter((x) => x.status === "fulfilled").length).toBe(1);
    expect(await stock(cir)).toBe(0);
    // remise à 3 pour la suite
    await owner.query("UPDATE orders SET status='cancelled'"); await owner.query("UPDATE products SET stock=3 WHERE id=$1", [cir]);
  });
  it("annulation par le fidèle : stock restitué ; seul le propriétaire peut annuler", async () => {
    const o = await createOrder(member, { items: [{ productId: cir, quantity: 2 }], ...client });
    expect(await stock(cir)).toBe(1);
    await expect(cancelMyOrder(other, o.id)).rejects.toMatchObject({ status: 404 });
    await cancelMyOrder(member, o.id);
    expect(await stock(cir)).toBe(3); expect(await orderStatus(o.id)).toBe("cancelled");
    await expect(cancelMyOrder(member, o.id)).rejects.toMatchObject({ status: 409 });
  });
  it("le fidèle ne voit que ses commandes", async () => {
    expect((await myOrders(member)).length).toBeGreaterThan(0);
    expect((await myOrders(other)).every((o) => o.id !== undefined)).toBe(true);
    const mine = new Set((await myOrders(member)).map((o) => o.id));
    for (const o of await myOrders(other)) expect(mine.has(o.id)).toBe(false);
  });
});

describe("paiement manuel : déclaré par le fidèle, confirmé par une personne autorisée", () => {
  let oid = "", tid = "";
  it("déclaration : la commande passe « à vérifier », jamais « payée »", async () => {
    oid = (await createOrder(member, { items: [{ productId: cir, quantity: 1 }], ...client })).id;
    await expect(declareOrderPayment(other, oid, { methodId: mm, payerReference: "TX1" })).rejects.toMatchObject({ status: 404 });
    await expect(declareOrderPayment(member, oid, { methodId: mm })).rejects.toMatchObject({ status: 400 });   // référence requise hors espèces
    await expect(declareOrderPayment(member, oid, { methodId: "00000000-0000-4000-8000-000000000000", payerReference: "X" })).rejects.toMatchObject({ status: 400 });
    expect(await declareOrderPayment(member, oid, { methodId: mm, payerReference: "MC-12345" })).toEqual({ status: "payment_to_verify" });
    expect(await orderStatus(oid)).toBe("payment_to_verify");
    await expect(declareOrderPayment(member, oid, { methodId: mm, payerReference: "MC-9999" })).rejects.toMatchObject({ status: 409 });
    await expect(cancelMyOrder(member, oid)).rejects.toMatchObject({ status: 409 });
  });
  it("une même référence ne peut pas être déclarée deux fois (anti double comptage)", async () => {
    const o2 = (await createOrder(other, { items: [{ productId: cir, quantity: 1 }], ...client })).id;
    await expect(declareOrderPayment(other, o2, { methodId: mm, payerReference: "mc-12345" })).rejects.toMatchObject({ status: 409 });
    await cancelMyOrder(other, o2);
  });
  it("seul payments.verify valide ; l'administrateur et le lecteur financier sont refusés", async () => {
    const list = await listTransactions(treasurer, { status: "to_verify" });
    tid = list.find((t) => t.target === "order" && t.targetId === oid)!.id;
    expect(list[0]).toMatchObject({ amountCents: 50000, currency: "HTG", methodCode: "moncash" });
    await expect(verifyTransaction(admin, tid, { decision: "confirm" })).rejects.toMatchObject({ status: 403 });
    await expect(verifyTransaction(reader, tid, { decision: "confirm" })).rejects.toMatchObject({ status: 403 });
    await expect(verifyTransaction(member, tid, { decision: "confirm" })).rejects.toMatchObject({ status: 403 });
    expect((await listTransactions(reader)).length).toBeGreaterThan(0);          // finance.read : lecture seule
    await expect(listTransactions(member)).rejects.toMatchObject({ status: 403 });
  });
  it("rejet : motif obligatoire, la commande redevient payable ; nouvelle déclaration possible", async () => {
    await expect(verifyTransaction(treasurer, tid, { decision: "reject" })).rejects.toMatchObject({ status: 400 });
    await verifyTransaction(treasurer, tid, { decision: "reject", reason: "Montant non reçu" });
    expect(await orderStatus(oid)).toBe("pending_payment");
    await expect(verifyTransaction(treasurer, tid, { decision: "confirm" })).rejects.toMatchObject({ status: 409 });
    await declareOrderPayment(member, oid, { methodId: mm, payerReference: "MC-67890" });
    tid = (await listTransactions(treasurer, { status: "to_verify" })).find((t) => t.targetId === oid)!.id;
  });
  it("confirmation : commande payée, événements journalisés ; on ne valide pas son propre paiement", async () => {
    await verifyTransaction(treasurer, tid, { decision: "confirm" });
    expect(await orderStatus(oid)).toBe("paid");
    const ev = (await owner.query("SELECT event FROM payment_events WHERE transaction_id=$1 ORDER BY id", [tid])).rows.map((r) => r.event);
    expect(ev).toEqual(["declared", "confirmed"]);
    const o3 = (await createOrder(treasurer, { items: [{ productId: bible, quantity: 1 }], ...client })).id;
    await declareOrderPayment(treasurer, o3, { methodId: cash });
    const own = (await listTransactions(treasurer, { status: "to_verify" })).find((t) => t.targetId === o3)!.id;
    await expect(verifyTransaction(treasurer, own, { decision: "confirm" })).rejects.toMatchObject({ status: 403 });
    await cancelMyOrder(treasurer, o3).catch(() => undefined);
  });
  it("préparation et remise : transitions contrôlées", async () => {
    await expect(updateOrderStatus(member, oid, { status: "ready" })).rejects.toMatchObject({ status: 403 });
    await expect(updateOrderStatus(admin, oid, { status: "completed" })).resolves.toEqual({ status: "completed" });
    await expect(updateOrderStatus(admin, oid, { status: "ready" })).rejects.toMatchObject({ status: 409 });
    await expect(updateOrderStatus(admin, oid, { status: "cancelled" })).rejects.toMatchObject({ status: 409 });
    expect((await listOrders(admin, { status: "completed" })).length).toBe(1);
    await expect(listOrders(member)).rejects.toMatchObject({ status: 403 });
  });
  it("annuler une commande payée : réservé à payments.verify, remboursement tracé, stock restitué", async () => {
    const before = (await stock(cir))!;
    const o = (await createOrder(member, { items: [{ productId: cir, quantity: 1 }], ...client })).id;
    await declareOrderPayment(member, o, { methodId: mm, payerReference: "MC-REF-2" });
    const t = (await listTransactions(treasurer, { status: "to_verify" })).find((x) => x.targetId === o)!.id;
    await verifyTransaction(treasurer, t, { decision: "confirm" });
    await expect(updateOrderStatus(admin, o, { status: "cancelled" })).rejects.toMatchObject({ status: 403 });
    await updateOrderStatus(treasurer, o, { status: "cancelled" });
    expect(await stock(cir)).toBe(before);
    expect((await owner.query("SELECT status FROM payment_transactions WHERE id=$1", [t])).rows[0].status).toBe("refunded");
  });
});

describe("dons et rapprochement", () => {
  let don = "";
  it("un don est déclaré « à vérifier » puis confirmé ; il n'est pas compté avant", async () => {
    await expect(declareDonation(member, { amountCents: 0, currency: "HTG", methodId: mm, payerReference: "D1" })).rejects.toMatchObject({ status: 400 });
    await expect(declareDonation(member, { amountCents: 1000, currency: "HTG", methodId: mm })).rejects.toMatchObject({ status: 400 });
    const d = await declareDonation(member, { amountCents: 250000, currency: "HTG", fund: "denier", methodId: mm, payerReference: "DON-1" });
    don = d.id; expect(d.status).toBe("to_verify");
    expect((await myDonations(member))[0]).toMatchObject({ status: "to_verify", fund: "denier" });
    expect((await myDonations(other)).length).toBe(0);
    const before = (await reconciliation(treasurer)).rows.filter((r) => r.target === "donation" && r.status === "confirmed");
    expect(before.length).toBe(0);
    const t = (await listTransactions(treasurer, { status: "to_verify" })).find((x) => x.targetId === don)!.id;
    await verifyTransaction(treasurer, t, { decision: "confirm" });
    expect((await owner.query("SELECT status FROM donations WHERE id=$1", [don])).rows[0].status).toBe("confirmed");
  });
  it("rapprochement : totaux par devise, moyen, type et statut ; lecture pour finance.read", async () => {
    const rows = (await reconciliation(reader)).rows;
    const d = rows.find((r) => r.target === "donation" && r.status === "confirmed")!;
    expect(d).toMatchObject({ currency: "HTG", methodCode: "moncash", count: 1, totalCents: "250000" });
    await expect(reconciliation(member)).rejects.toMatchObject({ status: 403 });
    await expect(reconciliation(reader, { from: "pas-une-date" })).rejects.toMatchObject({ status: 400 });
  });
  it("remboursement manuel d'un don confirmé : motif requis, une seule fois", async () => {
    const t = (await listTransactions(treasurer, { status: "confirmed" })).find((x) => x.targetId === don)!.id;
    await expect(refundTransaction(admin, t, { reason: "x" })).rejects.toMatchObject({ status: 403 });
    await expect(refundTransaction(treasurer, t, {})).rejects.toMatchObject({ status: 400 });
    await refundTransaction(treasurer, t, { reason: "Erreur de saisie" });
    await expect(refundTransaction(treasurer, t, { reason: "encore" })).rejects.toMatchObject({ status: 409 });
    expect((await owner.query("SELECT event FROM payment_events WHERE transaction_id=$1 ORDER BY id", [t])).rows.map((r) => r.event)).toEqual(["declared", "confirmed", "refunded"]);
  });
  it("export CSV : neutralise les formules et exige un droit financier", async () => {
    await declareDonation(other, { amountCents: 100, currency: "HTG", methodId: mm, payerReference: "=HYPERLINK(\"http://x\")" });
    const csv = await transactionsCsv(reader);
    expect(csv.split("\n")[0]).toBe("date,type,fonds,moyen,référence,montant,devise,statut,payeur");
    expect(csv).toContain("\"'=HYPERLINK("); expect(csv).not.toMatch(/,=HYPERLINK/);
    const forbidden = await exportRoute(new Request("http://x/api/admin/payments/export", { headers: { host: "x", authorization: `Bearer ${memberToken}` } }));
    expect(forbidden.status).toBe(403);
    const ok = await exportRoute(new Request("http://x/api/admin/payments/export", { headers: { host: "x", authorization: `Bearer ${readerToken}` } }));
    expect(ok.status).toBe(200); expect(ok.headers.get("content-type")).toContain("text/csv");
  });
});

describe("isolation entre églises et vie privée", () => {
  it("l'église B ne voit rien de A, ne peut pas traiter ses transactions ni commander ses produits", async () => {
    expect(await listProducts(adminB, { all: true })).toEqual([]);
    expect(await listTransactions(adminB).catch((e) => e.status)).toBe(403);   // admin B n'a pas finance.read
    await expect(createOrder(adminB, { items: [{ productId: cir, quantity: 1 }], ...client })).rejects.toMatchObject({ status: 409 });
    const t = (await owner.query("SELECT id FROM payment_transactions LIMIT 1")).rows[0].id;
    await expect(verifyTransaction(adminB, t, { decision: "confirm" })).rejects.toMatchObject({ status: 403 });
    await expect(updateOrderStatus(adminB, (await owner.query("SELECT id FROM orders LIMIT 1")).rows[0].id, { status: "cancelled" })).rejects.toMatchObject({ status: 404 });
  });
  it("route catalogue : authentification obligatoire", async () => {
    expect((await productsRoute(new Request("http://x/api/shop/products", { headers: { host: "x" } }))).status).toBe(401);
  });
  it("l'export de données personnelles contient commandes et dons", async () => {
    const d = await exportMyData(member);
    expect(d.orders.length).toBeGreaterThan(0); expect(d.donations.length).toBeGreaterThan(0);
  });
  it("suppression de compte : commandes et dons conservés mais détachés de la personne", async () => {
    const dr = await requestDeletion(member, {});
    await processDeletion(admin, dr.id, "process");
    const o = (await owner.query("SELECT user_id, contact_name, contact_phone FROM orders WHERE total_cents > 0 AND contact_name = '' LIMIT 1")).rows;
    expect(o.length).toBeGreaterThan(0); expect(o[0].user_id).toBeNull();
    expect((await owner.query("SELECT count(*)::int n FROM orders WHERE contact_name = 'Marie' AND user_id IS NULL")).rows[0].n).toBe(0);
    expect((await owner.query("SELECT count(*)::int n FROM donations WHERE user_id IS NULL")).rows[0].n).toBeGreaterThan(0);
    expect((await owner.query("SELECT count(*)::int n FROM payment_transactions")).rows[0].n).toBeGreaterThan(0);
  });
  it("l'application ne peut ni supprimer ni modifier le journal des paiements", async () => {
    const c = await appPool.connect();
    try {
      await c.query("BEGIN"); await c.query("SET LOCAL ROLE app_user"); await c.query("SELECT set_config('app.church_id',$1,true)", [A]);
      for (const q of ["DELETE FROM payment_events", "UPDATE payment_events SET detail='x'", "DELETE FROM payment_transactions", "DELETE FROM donations"]) {
        await c.query("SAVEPOINT s");
        await expect(c.query(q)).rejects.toMatchObject({ code: "42501" });
        await c.query("ROLLBACK TO s");
      }
    } finally { await c.query("ROLLBACK").catch(() => undefined); c.release(); }
  });
});
