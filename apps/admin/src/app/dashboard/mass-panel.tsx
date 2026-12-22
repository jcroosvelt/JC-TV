"use client";
import { useCallback, useEffect, useState } from "react";

type Api = <T = unknown>(path: string, init?: RequestInit) => Promise<T>;
type Opt = { id: string; kind: "type" | "circumstance"; label: string; active: boolean };
type Intention = { id: string; typeLabel: string; circumstanceLabel: string; forWhom: string; details: string; preferredDate: string | null; status: string; scheduledDate: string | null; response: string; displayName: string; createdAt: string };
const ST: Record<string, string> = { new: "Nouvelle", scheduled: "Programmée", celebrated: "Célébrée", cancelled: "Annulée" };
const day = (d: string) => new Date(d + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

/** Intentions de messe : demandes des fidèles (programmation, réponse) et options (types de messe, circonstances) gérées par l'église. */
export function MassPanel({ api, run }: { api: Api; run: (fn: () => Promise<unknown>, ok: string) => Promise<void> }) {
  const [list, setList] = useState<Intention[]>([]);
  const [opts, setOpts] = useState<{ types: Opt[]; circumstances: Opt[] }>({ types: [], circumstances: [] });
  const [edit, setEdit] = useState<Record<string, { date: string; response: string }>>({});
  const [add, setAdd] = useState({ type: "", circumstance: "" });
  const load = useCallback(async () => {
    setList(await api<Intention[]>("/api/admin/mass-intentions"));
    setOpts(await api("/api/admin/mass-options"));
  }, [api]);
  useEffect(() => { void load(); }, [load]);
  const act = (fn: () => Promise<unknown>, ok: string) => run(async () => { await fn(); await load(); }, ok);
  const patch = (id: string, b: object, ok: string) => act(() => api(`/api/admin/mass-intentions/${id}`, { method: "PATCH", body: JSON.stringify(b) }), ok);

  const optList = (kind: "type" | "circumstance", items: Opt[], title: string, hint: string) => (
    <div>
      <h3>{title}</h3>
      {items.map((o) => (
        <div key={o.id} className="row" style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ flex: 1, opacity: o.active ? 1 : 0.5 }}>{o.label}{o.active ? "" : " (masqué)"}</span>
          <button className="btn btn-ghost btn-sm" onClick={() => void act(() => api(`/api/admin/mass-options/${o.id}`, { method: "PATCH", body: JSON.stringify({ active: !o.active }) }), o.active ? "Option masquée." : "Option affichée.")}>{o.active ? "Masquer" : "Afficher"}</button>
          <button className="btn btn-ghost btn-sm" onClick={() => { if (confirm(`Supprimer « ${o.label} » ? Les demandes déjà reçues gardent leur libellé.`)) void act(() => api(`/api/admin/mass-options/${o.id}`, { method: "DELETE" }), "Option supprimée."); }}>Supprimer</button>
        </div>
      ))}
      <form style={{ display: "flex", gap: 8, marginTop: 8 }} onSubmit={(e) => { e.preventDefault(); const label = add[kind === "type" ? "type" : "circumstance"].trim(); if (!label) return; void act(async () => { await api("/api/admin/mass-options", { method: "POST", body: JSON.stringify({ kind, label }) }); setAdd({ ...add, [kind === "type" ? "type" : "circumstance"]: "" }); }, "Option ajoutée."); }}>
        <input placeholder={hint} maxLength={100} value={add[kind === "type" ? "type" : "circumstance"]} onChange={(e) => setAdd({ ...add, [kind === "type" ? "type" : "circumstance"]: e.target.value })} aria-label={hint} />
        <button className="btn btn-sm" type="submit">Ajouter</button>
      </form>
    </div>
  );

  return (
    <>
      <section className="card">
        <h2>Intentions de messe reçues</h2>
        <p className="muted">Données confidentielles. Programmez la messe et laissez un message au fidèle (il le verra dans l&apos;app, sous « Mes intentions de messe »).</p>
        {list.length === 0 && <p>Aucune intention pour le moment.</p>}
        {list.map((x) => {
          const e = edit[x.id] ?? { date: x.scheduledDate ?? x.preferredDate ?? "", response: x.response };
          return (
            <div key={x.id} className="row">
              <strong>{x.typeLabel}{x.circumstanceLabel ? ` — ${x.circumstanceLabel}` : ""}</strong> <em>({ST[x.status] ?? x.status})</em>
              <div>Pour : {x.forWhom}</div>
              {x.details && <div className="muted" style={{ whiteSpace: "pre-wrap" }}>{x.details}</div>}
              <div className="muted">De {x.displayName}{x.preferredDate ? ` — date souhaitée : ${day(x.preferredDate)}` : ""}{x.scheduledDate ? ` — programmée : ${day(x.scheduledDate)}` : ""}</div>
              <label>Date de la messe <input style={{ width: "auto" }} type="date" value={e.date} onChange={(ev) => setEdit({ ...edit, [x.id]: { ...e, date: ev.target.value } })} /></label>
              <input placeholder="Message pour le fidèle (ex. Messe de 7 h)" maxLength={1000} value={e.response} onChange={(ev) => setEdit({ ...edit, [x.id]: { ...e, response: ev.target.value } })} aria-label="Message pour le fidèle" />
              <div className="actions">
                <button className="btn btn-sm" onClick={() => void patch(x.id, { status: "scheduled", scheduledDate: e.date || null, response: e.response }, "Intention programmée.")}>Programmer</button>
                <button className="btn btn-ghost btn-sm" onClick={() => void patch(x.id, { status: "celebrated", response: e.response }, "Marquée célébrée.")}>Célébrée</button>
                <button className="btn btn-ghost btn-sm" onClick={() => void patch(x.id, { status: "cancelled", response: e.response }, "Annulée.")}>Annuler</button>
              </div>
            </div>
          );
        })}
      </section>
      <section className="card">
        <h2>Types de messe et circonstances proposés aux fidèles</h2>
        <p className="muted">Ajoutez, masquez ou supprimez : le formulaire de l&apos;app se met à jour tout de suite.</p>
        {optList("type", opts.types, "Types de messe", "Nouveau type (ex. Messe d'ordination)")}
        {optList("circumstance", opts.circumstances, "Pour quelle occasion", "Nouvelle circonstance (ex. Retraite)")}
      </section>
    </>
  );
}
