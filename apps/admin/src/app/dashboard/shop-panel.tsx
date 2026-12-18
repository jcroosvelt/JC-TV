"use client";
import { useCallback, useEffect, useState } from "react";
import { api, css } from "../ui";

type Prod = { id: string; name: string; priceCents: number; currency: string; stock: number | null; status: string; category: string };
type OrderItem = { name: string; quantity: number; unitPriceCents: number };
type Ord = { id: string; status: string; totalCents: number; currency: string; fulfillment: string; contactName: string; contactPhone: string; deliveryAddress: string; note: string; customer: string | null; items: OrderItem[]; createdAt: string };
type Meth = { id: string; code: string; label: string; instructions: string; enabled: boolean };
type Tx = { id: string; status: string; amountCents: number; currency: string; payerReference: string; methodLabel: string | null; target: string; fund: string | null; payer: string | null; createdAt: string };
type Rec = { currency: string; methodCode: string; target: string; status: string; count: number; totalCents: string };

const money = (c: number | string, cur: string) => `${(Number(c) / 100).toFixed(2).replace(".", ",")} ${cur}`;
const OS: Record<string, string> = { pending_payment: "attente de paiement", payment_to_verify: "paiement à vérifier", paid: "payée", ready: "prête", completed: "remise", cancelled: "annulée" };
const TS: Record<string, string> = { to_verify: "à vérifier", confirmed: "confirmé", rejected: "rejeté", refunded: "remboursé" };
const FUND: Record<string, string> = { general: "don général", quete: "quête", denier: "denier de l'Église", intention_messe: "intention de messe", construction: "construction", charity: "œuvres de charité", other: "autre" };
const METHODS: [string, string][] = [["moncash", "MonCash"], ["natcash", "NatCash"], ["paypal", "PayPal"], ["bank_transfer", "Virement bancaire"], ["zelle", "Zelle (instruction manuelle)"], ["cash", "Espèces"], ["other", "Autre"]];

/** Boutique, dons et paiements. Aucun paiement n'est confirmé sans validation humaine (payments.verify). */
export function ShopPanel({ perms }: { perms: string[] }) {
  const can = (p: string) => perms.includes(p);
  const [prods, setProds] = useState<Prod[]>([]); const [orders, setOrders] = useState<Ord[]>([]); const [meths, setMeths] = useState<Meth[]>([]);
  const [txs, setTxs] = useState<Tx[]>([]); const [rec, setRec] = useState<Rec[]>([]);
  const [msg, setMsg] = useState(""); const [err, setErr] = useState("");
  const [p, setP] = useState({ name: "", price: "", currency: "HTG", stock: "", category: "" });
  const [m, setM] = useState({ code: "moncash", label: "", instructions: "" });
  const [reasons, setReasons] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    try {
      if (can("shop.write")) { setProds((await api<{ products: Prod[] }>("/api/shop/products?all=1")).products); setOrders((await api<{ orders: Ord[] }>("/api/admin/orders")).orders); }
      if (can("payments.verify")) setMeths((await api<{ methods: Meth[] }>("/api/shop/payment-methods?all=1")).methods);
      if (can("payments.verify") || can("finance.read")) { setTxs((await api<{ transactions: Tx[] }>("/api/admin/payments")).transactions); setRec((await api<{ rows: Rec[] }>("/api/admin/payments/reconciliation")).rows); }
    } catch (x) { setErr((x as Error).message); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [perms.join(",")]);
  useEffect(() => { void load(); }, [load]);
  const run = async (fn: () => Promise<unknown>, ok: string) => { setErr(""); setMsg(""); try { await fn(); setMsg(ok); await load(); } catch (x) { setErr((x as Error).message); } };
  const patch = (url: string, body: object, ok: string) => run(() => api(url, { method: "PATCH", body: JSON.stringify(body) }), ok);
  if (!can("shop.write") && !can("payments.verify") && !can("finance.read")) return null;

  return (
    <>
      {err && <div role="alert" style={css.err}>{err}</div>}
      {msg && <div role="status" style={{ color: "#1b6e3a", marginBottom: 12 }}>{msg}</div>}
      {can("shop.write") && <section style={css.card}>
        <h2>Boutique</h2>
        <form onSubmit={(e) => { e.preventDefault(); const cents = Math.round(parseFloat(p.price.replace(",", ".")) * 100);
          void run(() => api("/api/admin/shop/products", { method: "POST", body: JSON.stringify({ name: p.name, priceCents: cents, currency: p.currency, category: p.category, stock: p.stock === "" ? null : Number(p.stock), status: "draft" }) }), "Produit enregistré en brouillon.")
            .then(() => setP({ ...p, name: "", price: "", stock: "" })); }}>
          <input style={css.input} placeholder="Nom du produit" value={p.name} maxLength={150} onChange={(e) => setP({ ...p, name: e.target.value })} required aria-label="Nom du produit" />
          <div style={{ display: "flex", gap: 8 }}>
            <input style={css.input} placeholder="Prix (ex. 500,00)" inputMode="decimal" value={p.price} onChange={(e) => setP({ ...p, price: e.target.value })} required aria-label="Prix" />
            <select style={{ ...css.input, width: 100 }} value={p.currency} onChange={(e) => setP({ ...p, currency: e.target.value })} aria-label="Devise"><option>HTG</option><option>USD</option></select>
            <input style={css.input} placeholder="Stock (vide = illimité)" inputMode="numeric" value={p.stock} onChange={(e) => setP({ ...p, stock: e.target.value })} aria-label="Stock" />
          </div>
          <input style={css.input} placeholder="Catégorie (facultatif)" value={p.category} maxLength={60} onChange={(e) => setP({ ...p, category: e.target.value })} aria-label="Catégorie" />
          <button style={css.btn} type="submit">Ajouter</button>
        </form>
        {prods.map((x) => (
          <div key={x.id} style={{ borderTop: "1px solid #eef1f7", padding: "10px 0" }}>
            <strong>{x.name}</strong> — {money(x.priceCents, x.currency)} — stock : {x.stock ?? "illimité"} <em>({x.status === "published" ? "publié" : x.status === "draft" ? "brouillon" : "archivé"})</em>
            <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
              {x.status !== "published" && <button style={css.btn2} onClick={() => patch(`/api/admin/shop/products/${x.id}`, { status: "published" }, "Produit publié.")}>Publier</button>}
              {x.status === "published" && <button style={css.btn2} onClick={() => patch(`/api/admin/shop/products/${x.id}`, { status: "archived" }, "Produit archivé.")}>Archiver</button>}
              <button style={css.btn2} onClick={() => { const v = prompt("Nouveau stock (vide = illimité)", x.stock === null ? "" : String(x.stock)); if (v !== null) void patch(`/api/admin/shop/products/${x.id}`, { stock: v === "" ? null : Number(v) }, "Stock mis à jour."); }}>Stock</button>
            </div>
          </div>
        ))}
        <h3>Commandes</h3>
        {orders.length === 0 && <p>Aucune commande.</p>}
        {orders.map((o) => (
          <div key={o.id} style={{ borderTop: "1px solid #eef1f7", padding: "10px 0" }}>
            <strong>{money(o.totalCents, o.currency)}</strong> — {OS[o.status] ?? o.status} — {o.customer ?? "compte supprimé"} ({o.contactName}, {o.contactPhone}) — {o.fulfillment === "pickup" ? "retrait" : `livraison : ${o.deliveryAddress}`}
            <div style={{ fontSize: 13 }}>{o.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")}{o.note ? ` — « ${o.note} »` : ""}</div>
            <div style={{ display: "flex", gap: 8, marginTop: 6, flexWrap: "wrap" }}>
              {o.status === "paid" && <button style={css.btn2} onClick={() => patch(`/api/admin/orders/${o.id}`, { status: "ready" }, "Commande prête.")}>Marquer prête</button>}
              {(o.status === "paid" || o.status === "ready") && <button style={css.btn2} onClick={() => patch(`/api/admin/orders/${o.id}`, { status: "completed" }, "Commande remise.")}>Marquer remise</button>}
              {["pending_payment", "payment_to_verify", "paid"].includes(o.status) && <button style={css.btn2} onClick={() => { if (confirm("Annuler cette commande ? Le stock sera restitué.")) void patch(`/api/admin/orders/${o.id}`, { status: "cancelled" }, "Commande annulée."); }}>Annuler</button>}
            </div>
          </div>
        ))}
      </section>}

      {(can("payments.verify") || can("finance.read")) && <section style={css.card}>
        <h2>Dons et paiements</h2>
        <p style={{ fontSize: 13 }}>Les paiements sont déclarés par les fidèles puis vérifiés ici. Rien n'est confirmé automatiquement : comparez avec votre relevé (MonCash, banque, caisse…).</p>
        <h3>À vérifier</h3>
        {txs.filter((t) => t.status === "to_verify").length === 0 && <p>Rien à vérifier.</p>}
        {txs.filter((t) => t.status === "to_verify").map((t) => (
          <div key={t.id} style={{ borderTop: "1px solid #eef1f7", padding: "10px 0" }}>
            <strong>{money(t.amountCents, t.currency)}</strong> — {t.target === "order" ? "commande" : `don (${FUND[t.fund ?? "general"] ?? t.fund})`} — {t.methodLabel ?? "?"} — réf. <code>{t.payerReference || "—"}</code> — {t.payer ?? "compte supprimé"}
            {can("payments.verify") && <div style={{ display: "flex", gap: 8, marginTop: 6, flexWrap: "wrap" }}>
              <button style={css.btn2} onClick={() => patch(`/api/admin/payments/${t.id}`, { decision: "confirm" }, "Paiement confirmé.")}>Confirmer (reçu)</button>
              <input style={{ ...css.input, width: 220, marginBottom: 0 }} placeholder="Motif du rejet" value={reasons[t.id] ?? ""} onChange={(e) => setReasons({ ...reasons, [t.id]: e.target.value })} aria-label="Motif du rejet" />
              <button style={css.btn2} onClick={() => patch(`/api/admin/payments/${t.id}`, { decision: "reject", reason: reasons[t.id] ?? "" }, "Paiement rejeté.")}>Rejeter</button>
            </div>}
          </div>
        ))}
        <h3>Rapprochement</h3>
        {rec.length === 0 ? <p>Aucune transaction.</p> : (
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
            <thead><tr style={{ textAlign: "left" }}><th>Devise</th><th>Moyen</th><th>Type</th><th>Statut</th><th>Nombre</th><th>Total</th></tr></thead>
            <tbody>{rec.map((r, i) => <tr key={i} style={{ borderTop: "1px solid #eef1f7" }}><td>{r.currency}</td><td>{r.methodCode}</td><td>{r.target === "order" ? "commandes" : "dons"}</td><td>{TS[r.status] ?? r.status}</td><td>{r.count}</td><td>{money(r.totalCents, r.currency)}</td></tr>)}</tbody>
          </table>
        )}
        <p><a href="/api/admin/payments/export" style={{ color: "#0b3d91" }}>Exporter les transactions (CSV)</a></p>
        {can("payments.verify") && <>
          <h3>Moyens de paiement proposés aux fidèles</h3>
          {meths.map((x) => (
            <div key={x.id} style={{ borderTop: "1px solid #eef1f7", padding: "8px 0" }}>
              <strong>{x.label}</strong> <em>({x.enabled ? "actif" : "désactivé"})</em><div style={{ fontSize: 13, whiteSpace: "pre-wrap" }}>{x.instructions}</div>
              <button style={css.btn2} onClick={() => patch(`/api/admin/payment-methods/${x.id}`, { enabled: !x.enabled }, "Moyen de paiement mis à jour.")}>{x.enabled ? "Désactiver" : "Activer"}</button>
            </div>
          ))}
          <form onSubmit={(e) => { e.preventDefault(); void run(() => api("/api/admin/payment-methods", { method: "POST", body: JSON.stringify(m) }), "Moyen de paiement ajouté.").then(() => setM({ ...m, label: "", instructions: "" })); }}>
            <select style={{ ...css.input, width: "auto" }} value={m.code} onChange={(e) => setM({ ...m, code: e.target.value })} aria-label="Type de moyen">{METHODS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            <input style={css.input} placeholder="Libellé affiché (ex. MonCash)" value={m.label} maxLength={80} onChange={(e) => setM({ ...m, label: e.target.value })} required aria-label="Libellé" />
            <textarea style={{ ...css.input, minHeight: 60 }} placeholder="Instructions (numéro à créditer, nom du bénéficiaire…). Jamais de mot de passe ni de clé." value={m.instructions} maxLength={2000} onChange={(e) => setM({ ...m, instructions: e.target.value })} aria-label="Instructions" />
            <button style={css.btn} type="submit">Ajouter ce moyen</button>
          </form>
        </>}
      </section>}
    </>
  );
}
