"use client";
import { useCallback, useEffect, useState } from "react";
import { api, css } from "../ui";

type Me = { user: { displayName: string }; role: string; permissions: string[] };
type Cfg = { name: string; theme: { primary?: string; secondary?: string }; languages: string[]; enabledModules: string[] };
type Ann = { id: string; title: string; body: string; status: string; urgent: boolean };
const STATUS: Record<string, string> = { draft: "brouillon", published: "publiée", archived: "archivée" };
const MODULES: [string, string][] = [["home", "Accueil"], ["live", "Direct"], ["radio", "Radio"], ["reading", "Lecture du jour"], ["prayer", "Prière"],
  ["events", "Calendrier"], ["groups", "Groupes"], ["teachings", "Enseignements"], ["songs", "Chants"], ["news", "Actualités"]];

export default function Dashboard() {
  const [me, setMe] = useState<Me | null>(null); const [cfg, setCfg] = useState<Cfg | null>(null); const [anns, setAnns] = useState<Ann[]>([]);
  const [msg, setMsg] = useState(""); const [err, setErr] = useState("");
  const can = (p: string) => !!me?.permissions.includes(p);

  const load = useCallback(async () => {
    try {
      const m = await api<Me>("/api/auth/me"); setMe(m);
      setCfg(await api<Cfg>("/api/config"));
      setAnns(await api<Ann[]>("/api/announcements" + (m.permissions.includes("content.write") ? "?all=1" : "")));
    } catch (x) { if ((x as { status?: number }).status === 401) location.href = "/login"; else setErr((x as Error).message); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setErr(""); setMsg("");
    try { await fn(); setMsg(ok); await load(); } catch (x) { setErr((x as Error).message); }
  };
  if (!me || !cfg) return <main style={css.page}>{err || "Chargement…"}</main>;

  return (
    <main style={css.page}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h1>{cfg.name}</h1>
        <button style={css.btn2} onClick={async () => { await api("/api/auth/logout", { method: "POST", body: "{}" }); location.href = "/login"; }}>Déconnexion</button>
      </header>
      <p>Connecté : {me.user.displayName} ({me.role})</p>
      {err && <div role="alert" style={css.err}>{err}</div>}
      {msg && <div role="status" style={{ color: "#1b6e3a", marginBottom: 12 }}>{msg}</div>}

      {can("content.write") && <AnnouncementForm onCreate={(b) => run(() => api("/api/announcements", { method: "POST", body: JSON.stringify(b) }), "Annonce enregistrée.")} />}
      <section style={css.card}>
        <h2>Annonces</h2>
        {anns.length === 0 && <p>Aucune annonce.</p>}
        {anns.map((a) => (
          <div key={a.id} style={{ borderTop: "1px solid #eef1f7", padding: "10px 0" }}>
            <strong>{a.urgent ? "⚠ " : ""}{a.title}</strong> <em>({STATUS[a.status] ?? a.status})</em>
            <div style={{ whiteSpace: "pre-wrap" }}>{a.body}</div>
            {can("content.write") && <div style={{ marginTop: 6, display: "flex", gap: 8 }}>
              {a.status !== "published" && <button style={css.btn2} onClick={() => run(() => api(`/api/announcements/${a.id}`, { method: "PATCH", body: JSON.stringify({ status: "published" }) }), "Publiée.")}>Publier</button>}
              {a.status !== "archived" && <button style={css.btn2} onClick={() => run(() => api(`/api/announcements/${a.id}`, { method: "PATCH", body: JSON.stringify({ status: "archived" }) }), "Archivée.")}>Archiver</button>}
            </div>}
          </div>
        ))}
      </section>

      {can("church.manage") && <SettingsForm cfg={cfg} onSave={(b) => run(() => api("/api/admin/settings", { method: "PUT", body: JSON.stringify(b) }), "Réglages enregistrés.")} />}
    </main>
  );
}

function AnnouncementForm({ onCreate }: { onCreate: (b: object) => void }) {
  const [title, setTitle] = useState(""); const [body, setBody] = useState(""); const [urgent, setUrgent] = useState(false);
  return (
    <form style={css.card} onSubmit={(e) => { e.preventDefault(); onCreate({ title, body, urgent, status: "draft" }); setTitle(""); setBody(""); setUrgent(false); }}>
      <h2>Nouvelle annonce</h2>
      <input style={css.input} placeholder="Titre" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} required aria-label="Titre" />
      <textarea style={{ ...css.input, minHeight: 90 }} placeholder="Texte" value={body} onChange={(e) => setBody(e.target.value)} aria-label="Texte" />
      <label><input type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} /> Urgente</label>{" "}
      <button style={css.btn} type="submit">Enregistrer en brouillon</button>
    </form>
  );
}

function SettingsForm({ cfg, onSave }: { cfg: Cfg; onSave: (b: object) => void }) {
  const [name, setName] = useState(cfg.name);
  const [primary, setPrimary] = useState(cfg.theme.primary ?? "#0b3d91"); const [secondary, setSecondary] = useState(cfg.theme.secondary ?? "#d4a017");
  const [mods, setMods] = useState<string[]>(cfg.enabledModules);
  const toggle = (m: string) => setMods((x) => (x.includes(m) ? x.filter((y) => y !== m) : [...x, m]));
  return (
    <form style={css.card} onSubmit={(e) => { e.preventDefault(); onSave({ name, theme: { primary, secondary, mode: "system" }, enabledModules: mods }); }}>
      <h2>Réglages de l'application</h2>
      <label>Nom de l'église<input style={css.input} value={name} maxLength={120} onChange={(e) => setName(e.target.value)} required /></label>
      <label>Couleur principale <input type="color" value={primary} onChange={(e) => setPrimary(e.target.value)} /></label>{" "}
      <label>Couleur secondaire <input type="color" value={secondary} onChange={(e) => setSecondary(e.target.value)} /></label>
      <fieldset style={{ margin: "12px 0" }}><legend>Rubriques visibles dans l'application</legend>
        {MODULES.map(([k, l]) => <label key={k} style={{ display: "inline-block", marginRight: 14 }}><input type="checkbox" checked={mods.includes(k)} onChange={() => toggle(k)} /> {l}</label>)}
      </fieldset>
      <button style={css.btn} type="submit" disabled={mods.length === 0}>Enregistrer</button>
    </form>
  );
}
