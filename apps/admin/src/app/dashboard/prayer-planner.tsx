"use client";
import { useCallback, useEffect, useState } from "react";

type Api = <T = unknown>(path: string, init?: RequestInit) => Promise<T>;
type DayPrayer = { date: string; title: string; body: string; status: "draft" | "published" };
type Lib = { id: string; title: string; body: string; category: string; status: string };
type Draft = { title: string; body: string };

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const next7 = () => Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() + i); return iso(d); });

/**
 * Planificateur de la prière du jour : 7 jours d'avance, une carte par jour.
 * « Programmer » publie la prière pour sa date : elle apparaît dans l'app uniquement ce jour-là.
 */
export function PrayerPlanner({ api, run }: { api: Api; run: (fn: () => Promise<unknown>, ok: string) => Promise<void> }) {
  const days = next7();
  const [saved, setSaved] = useState<Record<string, DayPrayer>>({});
  const [draft, setDraft] = useState<Record<string, Draft>>({});
  const [lib, setLib] = useState<Lib[]>([]);
  const load = useCallback(async () => {
    const r = await api<{ prayers: DayPrayer[] }>(`/api/admin/daily?from=${days[0]}&to=${days[6]}`);
    const m: Record<string, DayPrayer> = {}; for (const p of r.prayers) m[p.date] = p;
    setSaved(m);
    setDraft((d) => { const n = { ...d }; for (const day of days) if (!n[day]) n[day] = { title: m[day]?.title ?? "", body: m[day]?.body ?? "" }; return n; });
    setLib((await api<Lib[]>("/api/prayers")).filter((p) => p.status === "published"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api]);
  useEffect(() => { void load(); }, [load]);

  const save = (day: string, status: "draft" | "published", ok: string) => run(async () => {
    const d = draft[day]!;
    await api(`/api/admin/daily/prayer/${day}`, { method: "PUT", body: JSON.stringify({ title: d.title, body: d.body, status }) });
    await load();
  }, ok);
  const label = (day: string) => new Date(day + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });

  return (
    <section className="card" aria-label="Planificateur de la prière du jour">
      <h2>Prière du jour : programmer 7 jours d&apos;avance</h2>
      <p className="muted">Préparez les prières de la semaine. Une prière « programmée » est visible dans l&apos;app seulement le jour choisi. Vous pouvez la prendre dans votre bibliothèque ou l&apos;écrire.</p>
      {days.map((day, i) => {
        const s = saved[day]; const d = draft[day] ?? { title: "", body: "" };
        const state = !s ? "vide" : s.status === "published" ? "programmée" : "brouillon";
        return (
          <div key={day} className="row">
            <strong>{i === 0 ? "Aujourd'hui" : i === 1 ? "Demain" : label(day)}</strong> <span className="muted">{i < 2 ? label(day) : ""}</span>{" "}
            <em style={{ color: state === "programmée" ? "#15803d" : undefined }}>{state === "programmée" ? "✔ programmée" : state}</em>
            <select aria-label={`Prière de la bibliothèque pour le ${label(day)}`} value="" onChange={(e) => { const p = lib.find((x) => x.id === e.target.value); if (p) setDraft({ ...draft, [day]: { title: p.title, body: p.body } }); }}>
              <option value="">Choisir dans la bibliothèque…</option>
              {lib.map((p) => <option key={p.id} value={p.id}>{p.category} — {p.title}</option>)}
            </select>
            <input placeholder="Titre" value={d.title} maxLength={200} onChange={(e) => setDraft({ ...draft, [day]: { ...d, title: e.target.value } })} aria-label={`Titre de la prière du ${label(day)}`} />
            <textarea style={{ minHeight: 80 }} placeholder="Texte de la prière" value={d.body} onChange={(e) => setDraft({ ...draft, [day]: { ...d, body: e.target.value } })} aria-label={`Texte de la prière du ${label(day)}`} />
            <div className="actions">
              <button className="btn btn-sm" disabled={!d.title.trim() || !d.body.trim()} onClick={() => void save(day, "published", "Prière programmée.")}>Programmer</button>
              <button className="btn btn-ghost btn-sm" disabled={!d.title.trim() || !d.body.trim()} onClick={() => void save(day, "draft", "Brouillon enregistré.")}>Brouillon</button>
              {s?.status === "published" && <button className="btn btn-ghost btn-sm" onClick={() => void save(day, "draft", "Prière retirée du programme (brouillon).")}>Retirer du programme</button>}
            </div>
          </div>
        );
      })}
    </section>
  );
}
