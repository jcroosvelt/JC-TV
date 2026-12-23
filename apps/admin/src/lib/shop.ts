import { z } from "zod";
import { withChurch, type Tx } from "./db";
import { orderChanged } from "./auto-notify";
import { AuthError, requirePermission, type SessionInfo } from "./auth";
import { getPaymentProvider } from "./payment-providers";

const bad = (m = "Requête invalide.") => new AuthError(400, m);
const uuid = z.string().uuid();
const audit = (tx: Tx, a: SessionInfo, action: string, entity: string, id: string | null) =>
  tx.query("INSERT INTO audit_logs(church_id,actor_user_id,action,entity,entity_id) VALUES ($1,$2,$3,$4,$5)", [a.churchId, a.userId, action, entity, id]);
const parse = <T>(schema: z.ZodType<T>, raw: unknown): T => {
  const p = schema.safeParse(raw);
  if (!p.success) throw bad(p.error.issues[0]?.message);
  return p.data;
};
const must = (id: string, what: string) => { if (!uuid.safeParse(id).success) throw new AuthError(404, `${what} introuvable.`); };

const currency = z.string().regex(/^[A-Z]{3}$/, "Devise sur 3 lettres majuscules (ex. HTG, USD).");
const httpsUrl = z.string().trim().max(2000).regex(/^https:\/\/[^\s]+$/, "Adresse https obligatoire.");

/* ---------- Moyens de paiement (instructions affichées ; aucun paiement n'est traité ici) ---------- */
const MethodFields = {
  code: z.enum(["moncash", "natcash", "paypal", "bank_transfer", "zelle", "cash", "other"]),
  label: z.string().trim().min(1).max(80), instructions: z.string().max(2000), enabled: z.boolean(), sortOrder: z.number().int().min(0).max(1000),
};
export const MethodInput = z.object({ ...MethodFields, instructions: MethodFields.instructions.default(""), enabled: MethodFields.enabled.default(true), sortOrder: MethodFields.sortOrder.default(0),
  provider: z.string().regex(/^[a-z][a-z0-9_]{1,29}$/).optional() }).strict();   // provider présent = paiement en ligne
const MethodPatch = z.object(MethodFields).partial().strict();
const methodCols = `id, code, label, instructions, enabled, sort_order AS "sortOrder", kind`;

export async function listPaymentMethods(a: SessionInfo, all = false) {
  const staff = all && a.permissions.includes("payments.verify");
  return withChurch(a.churchId, async (tx) => (await tx.query(
    `SELECT ${methodCols} FROM payment_methods ${staff ? "" : "WHERE enabled"} ORDER BY sort_order, label`)).rows);
}
export async function createPaymentMethod(a: SessionInfo, raw: unknown) {
  requirePermission(a, "payments.verify");
  const d = parse(MethodInput, raw);
  if (d.provider && !getPaymentProvider(d.provider)) throw bad("Ce fournisseur de paiement n'est pas activé sur le serveur.");
  return withChurch(a.churchId, async (tx) => {
    const row = (await tx.query(`INSERT INTO payment_methods(church_id,code,label,instructions,enabled,sort_order,kind,provider) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING ${methodCols}`,
      [a.churchId, d.code, d.label, d.instructions, d.enabled, d.sortOrder, d.provider ? "online" : "manual", d.provider ?? null])).rows[0];
    await audit(tx, a, "payment_method.create", "payment_method", row.id);
    return row;
  });
}
export async function updatePaymentMethod(a: SessionInfo, id: string, raw: unknown) {
  requirePermission(a, "payments.verify"); must(id, "Moyen de paiement");
  const d = parse(MethodPatch, raw);
  if (!Object.keys(d).length) throw bad("Rien à modifier.");
  return withChurch(a.churchId, async (tx) => {
    const row = (await tx.query(
      `UPDATE payment_methods SET code=COALESCE($2,code), label=COALESCE($3,label), instructions=COALESCE($4,instructions), enabled=COALESCE($5,enabled), sort_order=COALESCE($6,sort_order)
        WHERE id=$1 RETURNING ${methodCols}`, [id, d.code ?? null, d.label ?? null, d.instructions ?? null, d.enabled ?? null, d.sortOrder ?? null])).rows[0];
    if (!row) throw new AuthError(404, "Moyen de paiement introuvable.");
    await audit(tx, a, "payment_method.update", "payment_method", id);
    return row;
  });
}

/* ---------- Catalogue ---------- */
const ProductFields = {
  name: z.string().trim().min(1).max(150), description: z.string().max(3000), category: z.string().trim().max(60),
  priceCents: z.number().int().min(0).max(100_000_000), currency, imageUrl: httpsUrl.nullable(),
  stock: z.number().int().min(0).max(1_000_000).nullable(), status: z.enum(["draft", "published", "archived"]),
};
export const ProductInput = z.object({
  name: ProductFields.name, description: ProductFields.description.default(""), category: ProductFields.category.default(""),
  priceCents: ProductFields.priceCents, currency: ProductFields.currency, imageUrl: ProductFields.imageUrl.default(null),
  stock: ProductFields.stock.default(null), status: ProductFields.status.default("draft"),
}).strict();
const ProductPatch = z.object(ProductFields).partial().strict();
const prodCols = `id, name, description, category, price_cents AS "priceCents", currency, image_url AS "imageUrl", stock, status, created_at AS "createdAt"`;

/** Membres : produits publiés, sans le niveau de stock exact (disponible oui/non). Personnel (shop.write + all) : tout. */
export async function listProducts(a: SessionInfo, opts: { all?: boolean } = {}) {
  const staff = !!opts.all && a.permissions.includes("shop.write");
  return withChurch(a.churchId, async (tx) => {
    const rows = (await tx.query(`SELECT ${prodCols} FROM products ${staff ? "" : "WHERE status = 'published'"} ORDER BY category, name LIMIT 500`)).rows;
    return staff ? rows : rows.map(({ stock, ...r }) => ({ ...r, available: stock === null || stock > 0 }));
  });
}
export async function createProduct(a: SessionInfo, raw: unknown) {
  requirePermission(a, "shop.write");
  const d = parse(ProductInput, raw);
  return withChurch(a.churchId, async (tx) => {
    const row = (await tx.query(
      `INSERT INTO products(church_id,name,description,category,price_cents,currency,image_url,stock,status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING ${prodCols}`,
      [a.churchId, d.name, d.description, d.category, d.priceCents, d.currency, d.imageUrl, d.stock, d.status])).rows[0];
    await audit(tx, a, "product.create", "product", row.id);
    return row;
  });
}
export async function updateProduct(a: SessionInfo, id: string, raw: unknown) {
  requirePermission(a, "shop.write"); must(id, "Produit");
  const d = parse(ProductPatch, raw);
  const keys = Object.keys(d) as (keyof typeof d)[];
  if (!keys.length) throw bad("Rien à modifier.");
  const col: Record<string, string> = { name: "name", description: "description", category: "category", priceCents: "price_cents", currency: "currency", imageUrl: "image_url", stock: "stock", status: "status" };
  return withChurch(a.churchId, async (tx) => {
    const sets = keys.map((k, i) => `${col[k]} = $${i + 2}`).join(", ");
    const row = (await tx.query(`UPDATE products SET ${sets}, updated_at = now() WHERE id = $1 RETURNING ${prodCols}`, [id, ...keys.map((k) => d[k])])).rows[0];
    if (!row) throw new AuthError(404, "Produit introuvable.");
    await audit(tx, a, "product.update", "product", id);
    return row;
  });
}

/* ---------- Commandes ---------- */
export const OrderInput = z.object({
  items: z.array(z.object({ productId: z.string().uuid(), quantity: z.number().int().min(1).max(100) }).strict()).min(1, "Panier vide.").max(50),
  fulfillment: z.enum(["pickup", "delivery"]),
  contactName: z.string().trim().max(120).default(""), contactPhone: z.string().trim().max(40).default(""),
  deliveryAddress: z.string().trim().max(300).default(""), note: z.string().trim().max(500).default(""),
}).strict();

const orderCols = `o.id, o.status, o.total_cents AS "totalCents", o.currency, o.fulfillment, o.contact_name AS "contactName", o.contact_phone AS "contactPhone",
  o.delivery_address AS "deliveryAddress", o.note, o.created_at AS "createdAt", o.updated_at AS "updatedAt"`;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const withItems = async (tx: Tx, rows: Record<string, any>[]): Promise<Record<string, any>[]> => {
  if (!rows.length) return rows;
  const items = (await tx.query(`SELECT order_id AS "orderId", product_id AS "productId", name, unit_price_cents AS "unitPriceCents", quantity
    FROM order_items WHERE order_id = ANY($1::uuid[]) ORDER BY name`, [rows.map((r) => r.id)])).rows;
  return rows.map((r) => ({ ...r, items: items.filter((i) => i.orderId === r.id).map(({ orderId, ...i }) => i) }));
};

export async function createOrder(a: SessionInfo, raw: unknown) {
  const d = parse(OrderInput, raw);
  if (d.fulfillment === "delivery" && !d.deliveryAddress) throw bad("Adresse de livraison requise.");
  if (!d.contactName || !d.contactPhone) throw bad("Nom et téléphone de contact requis.");
  // Regroupe les doublons du panier.
  const qty = new Map<string, number>();
  for (const i of d.items) qty.set(i.productId, (qty.get(i.productId) ?? 0) + i.quantity);
  if ([...qty.values()].some((q) => q > 100)) throw bad("Quantité trop élevée.");
  return withChurch(a.churchId, async (tx) => {
    const ids = [...qty.keys()].sort();
    const prods = (await tx.query("SELECT id, name, price_cents, currency, stock, status FROM products WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE", [ids])).rows;
    if (prods.length !== ids.length || prods.some((p) => p.status !== "published")) throw new AuthError(409, "Un produit n'est plus disponible.");
    if (new Set(prods.map((p) => p.currency)).size !== 1) throw new AuthError(409, "Les produits du panier n'ont pas la même devise.");
    let total = 0;
    for (const p of prods) {
      const q = qty.get(p.id)!;
      if (p.stock !== null && p.stock < q) throw new AuthError(409, `Stock insuffisant : ${p.name}.`);
      total += p.price_cents * q;
    }
    if (total > 100_000_000) throw bad("Montant trop élevé.");
    for (const p of prods) if (p.stock !== null) await tx.query("UPDATE products SET stock = stock - $2, updated_at = now() WHERE id = $1", [p.id, qty.get(p.id)]);
    const o = (await tx.query(
      `INSERT INTO orders(church_id,user_id,total_cents,currency,fulfillment,contact_name,contact_phone,delivery_address,note) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [a.churchId, a.userId, total, prods[0].currency, d.fulfillment, d.contactName, d.contactPhone, d.fulfillment === "delivery" ? d.deliveryAddress : "", d.note])).rows[0];
    for (const p of prods) await tx.query("INSERT INTO order_items(church_id,order_id,product_id,name,unit_price_cents,quantity) VALUES ($1,$2,$3,$4,$5,$6)", [a.churchId, o.id, p.id, p.name, p.price_cents, qty.get(p.id)]);
    await audit(tx, a, "order.create", "order", o.id);
    const row = (await tx.query(`SELECT ${orderCols} FROM orders o WHERE id = $1`, [o.id])).rows;
    return (await withItems(tx, row))[0]!;
  });
}

export async function myOrders(a: SessionInfo) {
  return withChurch(a.churchId, async (tx) => withItems(tx, (await tx.query(
    `SELECT ${orderCols}, (SELECT t.status FROM payment_transactions t WHERE t.order_id = o.id ORDER BY t.created_at DESC LIMIT 1) AS "paymentStatus"
       FROM orders o WHERE o.user_id = $1 ORDER BY o.created_at DESC LIMIT 100`, [a.userId])).rows));
}

/** Restitue le stock d'une commande (annulation). À appeler dans la transaction qui change le statut. */
export async function restock(tx: Tx, orderId: string) {
  await tx.query(`UPDATE products p SET stock = p.stock + i.quantity, updated_at = now() FROM order_items i
    WHERE i.order_id = $1 AND i.product_id = p.id AND p.stock IS NOT NULL`, [orderId]);
}

export const DeclareInput = z.object({ methodId: z.string().uuid(), payerReference: z.string().trim().max(120).default("") }).strict();

/** Le fidèle déclare avoir payé : la commande passe « à vérifier », jamais « payée ». */
export async function declareOrderPayment(a: SessionInfo, orderId: string, raw: unknown) {
  must(orderId, "Commande");
  const d = parse(DeclareInput, raw);
  return withChurch(a.churchId, async (tx) => {
    const o = (await tx.query("SELECT id, status, total_cents, currency FROM orders WHERE id = $1 AND user_id = $2 FOR UPDATE", [orderId, a.userId])).rows[0];
    if (!o) throw new AuthError(404, "Commande introuvable.");
    if (o.status !== "pending_payment") throw new AuthError(409, "Cette commande n'attend pas de paiement.");
    const m = (await tx.query("SELECT code FROM payment_methods WHERE id = $1 AND enabled AND kind = 'manual'", [d.methodId])).rows[0];
    if (!m) throw bad("Moyen de paiement indisponible.");
    if (m.code !== "cash" && !d.payerReference) throw bad("Indiquez la référence de votre paiement.");
    let t;
    try {
      t = (await tx.query("INSERT INTO payment_transactions(church_id,order_id,method_id,amount_cents,currency,payer_reference) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id",
        [a.churchId, orderId, d.methodId, o.total_cents, o.currency, d.payerReference])).rows[0];
    } catch (e) {
      if ((e as { code?: string }).code === "23505") throw new AuthError(409, "Cette référence de paiement est déjà enregistrée.");
      throw e;
    }
    await tx.query("INSERT INTO payment_events(church_id,transaction_id,actor_user_id,event) VALUES ($1,$2,$3,'declared')", [a.churchId, t.id, a.userId]);
    await tx.query("UPDATE orders SET status = 'payment_to_verify', updated_at = now() WHERE id = $1", [orderId]);
    await audit(tx, a, "order.declare_payment", "order", orderId);
    return { status: "payment_to_verify" as const };
  });
}

export async function cancelMyOrder(a: SessionInfo, orderId: string) {
  must(orderId, "Commande");
  return withChurch(a.churchId, async (tx) => {
    const o = (await tx.query("SELECT status FROM orders WHERE id = $1 AND user_id = $2 FOR UPDATE", [orderId, a.userId])).rows[0];
    if (!o) throw new AuthError(404, "Commande introuvable.");
    if (o.status !== "pending_payment") throw new AuthError(409, "Cette commande ne peut plus être annulée ici : contactez la paroisse.");
    await tx.query("UPDATE orders SET status = 'cancelled', updated_at = now() WHERE id = $1", [orderId]);
    await restock(tx, orderId);
    await audit(tx, a, "order.cancel", "order", orderId);
    return { status: "cancelled" as const };
  });
}

/* ---------- Gestion des commandes (personnel) ---------- */
export async function listOrders(a: SessionInfo, opts: { status?: string } = {}) {
  requirePermission(a, "shop.write");
  if (opts.status && !["pending_payment", "payment_to_verify", "paid", "ready", "completed", "cancelled"].includes(opts.status)) throw bad("Statut inconnu.");
  return withChurch(a.churchId, async (tx) => withItems(tx, (await tx.query(
    `SELECT ${orderCols}, u.display_name AS "customer" FROM orders o LEFT JOIN users u ON u.id = o.user_id
      WHERE ($1::text IS NULL OR o.status = $1) ORDER BY o.created_at DESC LIMIT 300`, [opts.status ?? null])).rows));
}

const NEXT: Record<string, string[]> = { paid: ["ready", "completed"], ready: ["completed"] };
export async function updateOrderStatus(a: SessionInfo, orderId: string, raw: unknown) {
  requirePermission(a, "shop.write"); must(orderId, "Commande");
  const { status } = parse(z.object({ status: z.enum(["ready", "completed", "cancelled"]) }).strict(), raw);
  const result = await withChurch(a.churchId, async (tx) => {
    const o = (await tx.query("SELECT status FROM orders WHERE id = $1 FOR UPDATE", [orderId])).rows[0];
    if (!o) throw new AuthError(404, "Commande introuvable.");
    if (status === "cancelled") {
      if (!["pending_payment", "payment_to_verify", "paid"].includes(o.status)) throw new AuthError(409, "Cette commande ne peut plus être annulée.");
      if (o.status === "paid") {
        requirePermission(a, "payments.verify");   // annuler une commande payée implique un remboursement à tracer
        const t = (await tx.query("UPDATE payment_transactions SET status='refunded', verified_by=$2, verified_at=now() WHERE order_id=$1 AND status='confirmed' RETURNING id", [orderId, a.userId])).rows[0];
        if (t) await tx.query("INSERT INTO payment_events(church_id,transaction_id,actor_user_id,event,detail) VALUES ($1,$2,$3,'refunded','annulation de commande')", [a.churchId, t.id, a.userId]);
      } else {
        const t = (await tx.query("UPDATE payment_transactions SET status='rejected', reject_reason='commande annulée' WHERE order_id=$1 AND status='to_verify' RETURNING id", [orderId])).rows[0];
        if (t) await tx.query("INSERT INTO payment_events(church_id,transaction_id,actor_user_id,event,detail) VALUES ($1,$2,$3,'cancelled','commande annulée')", [a.churchId, t.id, a.userId]);
      }
      await restock(tx, orderId);
    } else if (!(NEXT[o.status] ?? []).includes(status)) throw new AuthError(409, "Transition de statut impossible.");
    await tx.query("UPDATE orders SET status = $2, updated_at = now() WHERE id = $1", [orderId, status]);
    await audit(tx, a, `order.${status}`, "order", orderId);
    return { status };
  });
  if (status !== "completed") await orderChanged(a.churchId, orderId, status);   // « remise » : la personne est là
  return result;
}
