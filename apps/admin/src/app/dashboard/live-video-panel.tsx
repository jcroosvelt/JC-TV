"use client";
import { useCallback, useEffect, useState } from "react";

type Api = <T = unknown>(path: string, init?: RequestInit) => Promise<T>;
type Input = { id: string; mediaId: string; title: string; status: string; liveStatus: string; playbackUrl: string; provider: string };
type Ingest = { rtmpsUrl: string; streamKey: string; srtUrl?: string; srtStreamId?: string; srtPassphrase?: string; whipUrl: string };
type State = { configured: boolean; provider: string; inputs: Input[] };

/**
 * Direct vidéo professionnel : OBS, régie vidéo (ATEM, vMix…), encodeur. Nécessite un fournisseur (Cloudflare Stream) configuré
 * dans les variables Vercel ; sinon ce bloc explique l'état et la solution gratuite (YouTube Live + lien).
 * La clé d'émission est un secret : relue à la demande, affichée masquée, jamais conservée par notre serveur.
 */
export function LiveVideoPanel({ api, run }: { api: Api; run: (fn: () => Promise<unknown>, ok: string) => Promise<void> }) {
  const [st, setSt] = useState<State | null>(null);
  const [title, setTitle] = useState("Messe en direct");
  const [rights, setRights] = useState("");
  const [ingest, setIngest] = useState<{ id: string; v: Ingest; reveal: boolean } | null>(null);
  const refresh = useCallback(async () => { setSt(await api<State>("/api/admin/live-inputs")); }, [api]);
  useEffect(() => { void refresh(); }, [refresh]);
  if (!st) return null;

  const show = (id: string) => run(async () => { setIngest({ id, v: await api<Ingest>(`/api/admin/live-inputs/${id}`), reveal: false }); }, "Réglages affichés.");
  const setState = (x: Input, status: string, liveStatus: string, ok: string) =>
    run(async () => { await api(`/api/media/${x.mediaId}`, { method: "PATCH", body: JSON.stringify({ status, liveStatus }) }); await refresh(); }, ok);

  return (
    <section className="card" aria-label="Direct vidéo OBS et régie">
      <h2>Direct vidéo : OBS et régie vidéo</h2>
      {!st.configured ? <>
        <p className="muted">Non activé : aucun fournisseur de diffusion n'est configuré pour cette église (Cloudflare Stream, payant ; voir docs/VIDEO.md).</p>
        <p><strong>En attendant, solution gratuite :</strong> OBS ou la régie envoie vers YouTube Live, puis créez un média « Direct » avec le lien YouTube dans « Nouveau média » ci-dessous.</p>
      </> : <>
        <p className="muted">Fournisseur : {st.provider}. Créez une entrée, puis collez l'adresse et la clé dans OBS (Paramètres → Diffusion → Service « Personnalisé ») ou dans votre régie.</p>
        <form onSubmit={(e) => { e.preventDefault(); void run(async () => { const r = await api<{ id: string; ingest: Ingest }>("/api/admin/live-inputs", { method: "POST", body: JSON.stringify({ title, rights, scheduledAt: null }) }); setIngest({ id: r.id, v: r.ingest, reveal: false }); await refresh(); }, "Entrée de direct créée."); }}>
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} required aria-label="Titre du direct" />
          <input value={rights} onChange={(e) => setRights(e.target.value)} maxLength={500} placeholder="Droits d'usage (obligatoire)" required aria-label="Droits d'usage du direct" />
          <button className="btn" type="submit">Créer une entrée de direct</button>
        </form>
      </>}
      {ingest && <div className="card" role="region" aria-label="Réglages d'émission">
        <h3>Réglages d'émission (secret : ne pas partager)</h3>
        <p><strong>OBS et la plupart des régies (RTMPS)</strong><br />Serveur : <code>{ingest.v.rtmpsUrl}</code><br />Clé de diffusion : <code>{ingest.reveal ? ingest.v.streamKey : "••••••••••••"}</code>{" "}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setIngest({ ...ingest, reveal: !ingest.reveal })}>{ingest.reveal ? "Masquer" : "Afficher la clé"}</button></p>
        {ingest.v.srtUrl && <p><strong>Régies récentes (SRT)</strong><br />Adresse : <code>{ingest.v.srtUrl}</code><br />Identifiant de flux : <code>{ingest.reveal ? ingest.v.srtStreamId : "••••"}</code><br />Mot de passe : <code>{ingest.reveal ? ingest.v.srtPassphrase : "••••••••"}</code></p>}
        <p><button type="button" className="btn btn-ghost btn-sm" onClick={() => setIngest(null)}>Fermer</button></p>
      </div>}
      {st.inputs.map((x) => (
        <div key={x.id} className="row">
          <strong>{x.title}</strong> <span className="muted">{x.status === "published" ? (x.liveStatus === "live" ? "En direct" : x.liveStatus === "ended" ? "Terminé" : "Annoncé") : x.status === "archived" ? "Archivé" : "Brouillon"}</span>
          <div className="actions">
            <button className="btn btn-ghost btn-sm" onClick={() => show(x.id)}>Réglages OBS / régie</button>
            {x.liveStatus !== "live" && <button className="btn btn-ghost btn-sm" onClick={() => setState(x, "published", "live", "Direct annoncé aux fidèles.")}>Passer en direct</button>}
            {x.liveStatus === "live" && <button className="btn btn-ghost btn-sm" onClick={() => setState(x, "published", "ended", "Direct terminé.")}>Terminer</button>}
            <button className="btn btn-ghost btn-sm" onClick={() => { if (confirm("Supprimer cette entrée (plus de facturation chez le fournisseur) ?")) void run(async () => { await api(`/api/admin/live-inputs/${x.id}`, { method: "DELETE" }); if (ingest?.id === x.id) setIngest(null); await refresh(); }, "Entrée supprimée."); }}>Supprimer</button>
          </div>
        </div>
      ))}
    </section>
  );
}
