"use client";
import { useCallback, useEffect, useState } from "react";

type Prayer = { id: string; title: string; category: string; body: string; sortOrder: number; status: "draft" | "published" };
type Api = <T = unknown>(path: string, init?: RequestInit) => Promise<T>;

/** Bibliothèque de prières : ajout, modification, masquage, suppression et import en masse. */
export function PrayersPanel({ api, run }: { api: Api; run: (fn: () => Promise<unknown>, ok: string) => Promise<void> }) {
  const [list, setList] = useState<Prayer[]>([]);
  const [edit, setEdit] = useState<Prayer | null>(null);
  const [f, setF] = useState({ title: "", category: "Prières essentielles", body: "", sortOrder: "0" });
  const [imp, setImp] = useState({ text: "", category: "Prières essentielles" });
  const load = useCallback(async () => { setList(await api<Prayer[]>("/api/prayers?all=1")); }, [api]);
  useEffect(() => { void load(); }, [load]);
  const act = (fn: () => Promise<unknown>, ok: string) => run(async () => { await fn(); await load(); }, ok);
  const cats = Array.from(new Set(list.map((p) => p.category)));
  const save = () => {
    const body = { title: f.title, category: f.category, body: f.body, sortOrder: Number(f.sortOrder) || 0 };
    void act(() => edit ? api(`/api/prayers/${edit.id}`, { method: "PATCH", body: JSON.stringify(body) }) : api("/api/prayers", { method: "POST", body: JSON.stringify(body) }), edit ? "Prière modifiée." : "Prière ajoutée.");
    setEdit(null); setF({ ...f, title: "", body: "" });
  };
  return (
    <>
      <section className="card">
        <h2>{edit ? "Modifier la prière" : "Ajouter une prière"}</h2>
        <p className="muted">Ces prières apparaissent dans l&apos;app, sur la page « Prière », sous la prière du jour.</p>
        <form onSubmit={(e) => { e.preventDefault(); save(); }}>
          <input placeholder="Titre (ex. Notre Père)" value={f.title} maxLength={150} onChange={(e) => setF({ ...f, title: e.target.value })} required aria-label="Titre" />
          <input list="prayer-cats" placeholder="Catégorie" value={f.category} maxLength={60} onChange={(e) => setF({ ...f, category: e.target.value })} required aria-label="Catégorie" />
          <datalist id="prayer-cats">{cats.map((c) => <option key={c} value={c} />)}</datalist>
          <textarea style={{ minHeight: 160 }} placeholder="Texte de la prière" value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} required aria-label="Texte" />
          <input type="number" min={0} placeholder="Ordre (0 = en premier)" value={f.sortOrder} onChange={(e) => setF({ ...f, sortOrder: e.target.value })} aria-label="Ordre" />
          <div className="actions">
            <button className="btn" type="submit">{edit ? "Enregistrer" : "Ajouter"}</button>
            {edit && <button type="button" className="btn btn-ghost" onClick={() => { setEdit(null); setF({ ...f, title: "", body: "" }); }}>Annuler</button>}
          </div>
        </form>
      </section>
      <section className="card">
        <h2>Importer plusieurs prières</h2>
        <p className="muted">Collez votre document. Chaque prière commence par une ligne « # Titre ». Une ligne « ## Catégorie » change la catégorie des prières qui suivent.</p>
        <textarea style={{ minHeight: 140 }} placeholder={"## Prières essentielles\n# Titre de la prière\nTexte…\n\n# Autre prière\nTexte…"} value={imp.text} onChange={(e) => setImp({ ...imp, text: e.target.value })} aria-label="Texte à importer" />
        <input placeholder="Catégorie par défaut" value={imp.category} maxLength={60} onChange={(e) => setImp({ ...imp, category: e.target.value })} aria-label="Catégorie par défaut" />
        <button className="btn" disabled={!imp.text.trim()} onClick={() => void act(async () => { await api("/api/prayers/import", { method: "POST", body: JSON.stringify(imp) }); setImp({ ...imp, text: "" }); }, "Prières importées.")}>Importer</button>
      </section>
      <section className="card">
        <h2>Prières de la bibliothèque ({list.length})</h2>
        {list.length === 0 && <p>Aucune prière pour le moment. Ajoutez-en ou importez votre document.</p>}
        {cats.map((c) => (
          <div key={c}>
            <h3>{c}</h3>
            {list.filter((p) => p.category === c).map((p) => (
              <div key={p.id} className="row">
                <strong>{p.title}</strong> <span className="muted">{p.status === "published" ? "" : "(masquée)"}</span>
                <div className="muted" style={{ whiteSpace: "pre-wrap" }}>{p.body.slice(0, 140)}{p.body.length > 140 ? "…" : ""}</div>
                <div className="actions">
                  <button className="btn btn-ghost btn-sm" onClick={() => { setEdit(p); setF({ title: p.title, category: p.category, body: p.body, sortOrder: String(p.sortOrder) }); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Modifier</button>
                  <button className="btn btn-ghost btn-sm" onClick={() => void act(() => api(`/api/prayers/${p.id}`, { method: "PATCH", body: JSON.stringify({ status: p.status === "published" ? "draft" : "published" }) }), p.status === "published" ? "Masquée." : "Publiée.")}>{p.status === "published" ? "Masquer" : "Publier"}</button>
                  <button className="btn btn-ghost btn-sm" onClick={() => { if (confirm(`Supprimer « ${p.title} » ?`)) void act(() => api(`/api/prayers/${p.id}`, { method: "DELETE" }), "Supprimée."); }}>Supprimer</button>
                </div>
              </div>
            ))}
          </div>
        ))}
      </section>
    </>
  );
}
