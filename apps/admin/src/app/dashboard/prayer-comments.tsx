"use client";
import { useCallback, useState } from "react";

type Comment = { id: string; body: string; createdAt: string; author: string };
type Api = <T = unknown>(path: string, init?: RequestInit) => Promise<T>;

/** Modération : le personnel voit les commentaires d'une intention du mur de prière et peut en supprimer. */
export function PrayerComments({ api, run, requestId }: { api: Api; run: (fn: () => Promise<unknown>, ok: string) => Promise<void>; requestId: string }) {
  const [list, setList] = useState<Comment[] | null>(null);
  const load = useCallback(async () => { setList(await api<Comment[]>(`/api/admin/requests/${requestId}/comments`)); }, [api, requestId]);
  if (list === null) return <button className="btn btn-ghost btn-sm" onClick={() => void load()}>Commentaires</button>;
  return (
    <div className="card" style={{ marginTop: 8 }}>
      <strong>Commentaires ({list.length})</strong>{" "}
      <button className="btn btn-ghost btn-sm" onClick={() => setList(null)}>Masquer</button>
      {list.length === 0 && <p className="muted">Aucun commentaire.</p>}
      {list.map((c) => (
        <div key={c.id} className="row">
          <div style={{ whiteSpace: "pre-wrap" }}>{c.body}</div>
          <div className="muted">{c.author} — {new Date(c.createdAt).toLocaleString("fr-FR")}</div>
          <button className="btn btn-ghost btn-sm" onClick={() => { if (confirm("Supprimer ce commentaire ?")) void run(async () => { await api(`/api/prayer-comments/${c.id}`, { method: "DELETE" }); await load(); }, "Commentaire supprimé."); }}>Supprimer</button>
        </div>
      ))}
    </div>
  );
}
