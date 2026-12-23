import { z } from "zod";
import { withChurch, type Tx } from "./db";
import { orderChanged } from "./auto-notify";
import { AuthError, requirePermission, type SessionInfo } from "./auth";
import { restock } from "./shop";

const bad = (m = "Requête invalide.") => new AuthError(400, m);
const parse = <T>(schema: z.ZodType<T>, raw: unknown): T => {
  const p = schema.safeParse(raw);
  if (!p.success) throw bad(p.error.issues[0]?.message);
  return p.data;
};
const audit = (tx: Tx, a: SessionInfo, action: string, entity: string, id: string | null) =>
  tx.query("INSERT INTO audit_logs(church_id,actor_user_id,action,entity,entity_id) VALUES ($1,$2,$3,$4,$5)", [a.churchId, a.userId, action, entity, id]);
const event = (tx: Tx, a: SessionInfo, tid: string, ev: string, detail = "") =>
  tx.query("INSERT INTO payment_events(church_id,transaction_id,actor_user_id,event,detail) VALUES ($1,$2,$3,$4,$5)", [a.churchId, tid, a.userId, ev, detail]);

/* ---------- Dons : déclarés par le fidèle, confirmés par une personne autorisée ---------- */
export const DonationInput = z.object({
  amountCents: z.number().int().min(1, "Montant invalide.").max(100_000_000),
  currency: z.string().regex(/^[A-Z]{3}$/, "Devise sur 3 lettres majuscules."),
  fund: z.enum(["general", "quete", "denier", "intention_messe", "construction", "charity", "other"]).default("general"),
  note: z.string().trim().max(300).default(""),
  methodId: z.string().uuid(),
  payerReference: z.string().trim().max(120).default(""),
}).strict();

export async function declareDonation(a: SessionInfo, raw: unknown) {
  const d = parse(DonationInput, raw);
  return withChurch(a.churchId, async (tx) => {
    const m = (await tx.query("SELECT code FROM payment_methods WHERE id = $1 AND enabled AND kind = 'manual'", [d.methodId])).rows[0];
    if (!m) throw bad("Moyen de paiement indisponible.");
    if (m.code !== "cash" && !d.payerReference) throw bad("Indiquez la référence de votre paiement.");
    const don = (await tx.query("INSERT INTO donations(church_id,user_id,amount_cents,currency,fund,note) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id", [a.churchId, a.userId, d.amountCents, d.currency, d.fund, d.note])).rows[0];
    let t;
    try {
      t = (await tx.query("INSERT INTO payment_transactions(church_id,donation_id,method_id,amount_cents,currency,payer_reference) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id",
        [a.churchId, don.id, d.methodId, d.amountCents, d.currency, d.payerReference])).rows[0];
    } catch (e) {
      if ((e as { code?: string }).code === "23505") throw new AuthError(409, "Cette référence de paiement est déjà enregistrée.");
      throw e;
    }
    await event(tx, a, t.id, "declared");
    await audit(tx, a, "donation.declare", "donation", don.id);
    return { id: don.id, status: "to_verify" as const };
  });
}

export async function myDonations(a: SessionInfo) {
  return withChurch(a.churchId, async (tx) => (await tx.query(
    `SELECT id, amount_cents AS "amountCents", currency, fund, note, status, created_at AS "createdAt" FROM donations WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100`, [a.userId])).rows);
}

/* ---------- Transactions, vérification, remboursement ---------- */
const tCols = `t.id, t.status, t.amount_cents AS "amountCents", t.currency, t.payer_reference AS "payerReference", t.created_at AS "createdAt", t.verified_at AS "verifiedAt",
  t.reject_reason AS "rejectReason", m.code AS "methodCode", m.label AS "methodLabel",
  CASE WHEN t.order_id IS NOT NULL THEN 'order' ELSE 'donation' END AS "target", COALESCE(t.order_id, t.donation_id) AS "targetId",
  d.fund AS "fund", COALESCE(uo.display_name, ud.display_name) AS "payer"`;
const tFrom = `FROM payment_transactions t LEFT JOIN payment_methods m ON m.id = t.method_id
  LEFT JOIN orders o ON o.id = t.order_id LEFT JOIN users uo ON uo.id = o.user_id
  LEFT JOIN donations d ON d.id = t.donation_id LEFT JOIN users ud ON ud.id = d.user_id`;

function readAccess(a: SessionInfo) {
  if (!a.permissions.includes("finance.read") && !a.permissions.includes("payments.verify")) throw new AuthError(403, "Permission insuffisante.");
}
const Filter = z.object({
  status: z.enum(["to_verify", "confirmed", "rejected", "refunded"]).optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
}).strict();

export async function listTransactions(a: SessionInfo, raw: Record<string, string | undefined> = {}) {
  readAccess(a);
  const f = parse(Filter, Object.fromEntries(Object.entries(raw).filter(([, v]) => v)));
  return withChurch(a.churchId, async (tx) => (await tx.query(
    `SELECT ${tCols} ${tFrom} WHERE ($1::text IS NULL OR t.status = $1) AND ($2::date IS NULL OR t.created_at >= $2::date)
       AND ($3::date IS NULL OR t.created_at < $3::date + 1) ORDER BY t.created_at DESC LIMIT 500`, [f.status ?? null, f.from ?? null, f.to ?? null])).rows);
}

export async function verifyTransaction(a: SessionInfo, id: string, raw: unknown) {
  requirePermission(a, "payments.verify");
  if (!z.string().uuid().safeParse(id).success) throw new AuthError(404, "Transaction introuvable.");
  const d = parse(z.object({ decision: z.enum(["confirm", "reject"]), reason: z.string().trim().max(300).default("") }).strict(), raw);
  if (d.decision === "reject" && !d.reason) throw bad("Motif du rejet requis.");
  let order: string | null = null;
  const result = await withChurch(a.churchId, async (tx) => {
    const t = (await tx.query("SELECT id, order_id, donation_id, status FROM payment_transactions WHERE id = $1 FOR UPDATE", [id])).rows[0];
    if (!t) throw new AuthError(404, "Transaction introuvable.");
    if (t.status !== "to_verify") throw new AuthError(409, "Cette transaction a déjà été traitée.");
    // Séparation des tâches : on ne valide pas son propre paiement.
    const owner = (await tx.query(t.order_id ? "SELECT user_id FROM orders WHERE id = $1" : "SELECT user_id FROM donations WHERE id = $1", [t.order_id ?? t.donation_id])).rows[0]?.user_id;
    if (owner && owner === a.userId) throw new AuthError(403, "Vous ne pouvez pas valider votre propre paiement.");
    const ok = d.decision === "confirm";
    await tx.query("UPDATE payment_transactions SET status=$2, verified_by=$3, verified_at=now(), reject_reason=$4 WHERE id=$1", [id, ok ? "confirmed" : "rejected", a.userId, ok ? "" : d.reason]);
    if (t.order_id) await tx.query("UPDATE orders SET status=$2, updated_at=now() WHERE id=$1 AND status='payment_to_verify'", [t.order_id, ok ? "paid" : "pending_payment"]);
    else await tx.query("UPDATE donations SET status=$2 WHERE id=$1", [t.donation_id, ok ? "confirmed" : "rejected"]);
    await event(tx, a, id, ok ? "confirmed" : "rejected", ok ? "" : d.reason);
    await audit(tx, a, ok ? "payment.confirm" : "payment.reject", "payment_transaction", id);
    order = t.order_id;
    return { status: ok ? ("confirmed" as const) : ("rejected" as const) };
  });
  if (order) await orderChanged(a.churchId, order, result.status === "confirmed" ? "paid" : "rejected");
  return result;
}

/** Remboursement MANUEL tracé (l'argent est rendu hors application). */
export async function refundTransaction(a: SessionInfo, id: string, raw: unknown) {
  requirePermission(a, "payments.verify");
  if (!z.string().uuid().safeParse(id).success) throw new AuthError(404, "Transaction introuvable.");
  const d = parse(z.object({ reason: z.string().trim().min(1, "Motif requis.").max(300) }).strict(), raw);
  return withChurch(a.churchId, async (tx) => {
    const t = (await tx.query("SELECT id, order_id, donation_id, status FROM payment_transactions WHERE id = $1 FOR UPDATE", [id])).rows[0];
    if (!t) throw new AuthError(404, "Transaction introuvable.");
    if (t.status !== "confirmed") throw new AuthError(409, "Seul un paiement confirmé peut être remboursé.");
    if (t.order_id) {
      const o = (await tx.query("SELECT status FROM orders WHERE id = $1 FOR UPDATE", [t.order_id])).rows[0];
      if (o.status === "completed") throw new AuthError(409, "Commande déjà remise : remboursement à traiter hors application.");
      await tx.query("UPDATE orders SET status='cancelled', updated_at=now() WHERE id=$1", [t.order_id]);
      await restock(tx, t.order_id);
    } else await tx.query("UPDATE donations SET status='rejected' WHERE id=$1", [t.donation_id]);
    await tx.query("UPDATE payment_transactions SET status='refunded', verified_by=$2, verified_at=now(), reject_reason=$3 WHERE id=$1", [id, a.userId, d.reason]);
    await event(tx, a, id, "refunded", d.reason);
    await audit(tx, a, "payment.refund", "payment_transaction", id);
    return { status: "refunded" as const };
  });
}

/* ---------- Rapprochement : totaux par statut, devise et moyen ---------- */
export async function reconciliation(a: SessionInfo, raw: Record<string, string | undefined> = {}) {
  readAccess(a);
  const f = parse(Filter.pick({ from: true, to: true }), Object.fromEntries(Object.entries(raw).filter(([k, v]) => v && k !== "status")));
  return withChurch(a.churchId, async (tx) => ({
    rows: (await tx.query(
      `SELECT t.currency, COALESCE(m.code,'?') AS "methodCode", CASE WHEN t.order_id IS NOT NULL THEN 'order' ELSE 'donation' END AS target, t.status,
              count(*)::int AS count, sum(t.amount_cents)::bigint::text AS "totalCents"
         FROM payment_transactions t LEFT JOIN payment_methods m ON m.id = t.method_id
        WHERE ($1::date IS NULL OR t.created_at >= $1::date) AND ($2::date IS NULL OR t.created_at < $2::date + 1)
        GROUP BY 1,2,3,4 ORDER BY 1,2,3,4`, [f.from ?? null, f.to ?? null])).rows,
  }));
}

const csvCell = (v: unknown) => {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;          // neutralise l'injection de formules (Excel/Sheets)
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export async function transactionsCsv(a: SessionInfo, raw: Record<string, string | undefined> = {}) {
  readAccess(a);
  const rows = await listTransactions(a, raw);
  const head = ["date", "type", "fonds", "moyen", "référence", "montant", "devise", "statut", "payeur"];
  const lines = rows.map((r) => [r.createdAt instanceof Date ? r.createdAt.toISOString() : r.createdAt, r.target, r.fund, r.methodLabel, r.payerReference,
    (r.amountCents / 100).toFixed(2), r.currency, r.status, r.payer].map(csvCell).join(","));
  return [head.join(","), ...lines].join("\n") + "\n";
}
