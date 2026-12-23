"use client";
import { useEffect, useState } from "react";

const LABELS: Record<string, string> = {
  radio: "La radio est à l'antenne (au plus une fois toutes les 2 heures)",
  liveVideo: "Un direct vidéo commence",
  eventReminder: "Rappel la veille d'un événement (le matin)",
  orders: "État d'une commande (à la personne concernée)",
  requests: "Réponse à une demande pastorale (à la personne concernée)",
};

export function AutoNotifyPanel() {
  const [v, setV] = useState<Record<string, boolean> | null>(null); const [err, setErr] = useState("");
  const call = async (init?: RequestInit) => {
    setErr("");
    try {
      const r = await fetch("/api/admin/notifications/auto", { ...init, headers: { "content-type": "application/json" } });
      if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? "Erreur.");
      setV(await r.json());
    } catch (x) { setErr((x as Error).message); }
  };
  useEffect(() => { void call(); }, []);
  return (
    <section className="card">
      <h2>Notifications automatiques</h2>
      <p className="muted">Elles partent toutes seules. Chaque fidèle peut aussi couper les directs ou les événements dans son profil.</p>
      {err && <div role="alert" className="alert alert-err">{err}</div>}
      {v && Object.entries(LABELS).map(([k, label]) => (
        <label key={k} style={{ display: "block", margin: "8px 0" }}>
          <input type="checkbox" checked={v[k] ?? true} onChange={(e) => { const on = e.target.checked; setV({ ...v, [k]: on }); void call({ method: "PUT", body: JSON.stringify({ [k]: on }) }); }} /> {label}
        </label>
      ))}
    </section>
  );
}
