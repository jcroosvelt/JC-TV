"use client";
import { useCallback, useEffect, useState } from "react";
import { api, css } from "../ui";
import { AutoNotifyPanel } from "./auto-notify-panel";
import { ShopPanel } from "./shop-panel";
import { PrayersPanel } from "./prayers-panel";
import { MembersPanel } from "./members-panel";
import { PrayerComments } from "./prayer-comments";
import { LiveAudioPanel } from "./live-audio-panel";
import { MassPanel } from "./mass-panel";
import { PrayerPlanner } from "./prayer-planner";
import { LiveVideoPanel } from "./live-video-panel";

type Me = { user: { displayName: string }; role: string; permissions: string[] };
type Cfg = { name: string; theme: { primary?: string; secondary?: string }; languages: string[]; enabledModules: string[]; registrationOpen?: boolean };
type Ev = { id: string; title: string; location: string; startsAt: string; capacity: number | null; registrationOpen: boolean; status: string; registeredCount: number };
type Grp = { id: string; name: string; kind: string; schedule: string; location: string; status: string };
type Med = { id: string; kind: string; title: string; mediaType: string; liveStatus: string | null; status: string; rights: string };
type PrayerReq = { id: string; body: string; category: string; sharePublic: boolean; moderation: string; status: string; displayName: string };
type PastoralReq = { id: string; kind: string; subject: string; message: string; contactPreference: string; contactValue: string; status: string; response: string; displayName: string; email: string };
type DelReq = { id: string; reason: string; displayName: string; email: string };
type Camp = { id: string; category: string; title: string; body: string; audience: string; status: string; scheduledAt: string | null; recipients: number; delivered: number; failed: number; invalidTokens: number };
type Rep = { id: string; reason: string; details: string; messageId: string; body: string; authorName: string; authorId: string; reportCount: number };
type San = { id: string; displayName: string; kind: string; reason: string; expiresAt: string | null };
type Ann = { id: string; title: string; body: string; status: string; urgent: boolean };
const STATUS: Record<string, string> = { draft: "brouillon", published: "publiée", archived: "archivée" };
const EV_STATUS: Record<string, string> = { draft: "brouillon", published: "publié", cancelled: "annulé" };
const KIND: Record<string, string> = { live: "direct", radio: "radio", teaching: "enseignement" };
const LIVE: Record<string, string> = { scheduled: "planifié", live: "en cours", ended: "terminé" };
const NCAT: Record<string, string> = { announcements: "Annonces", live: "Directs", events: "Événements", daily: "Lecture du jour" };
const NST: Record<string, string> = { draft: "brouillon", scheduled: "programmée", sending: "en cours", sent: "envoyée", cancelled: "annulée" };
const PK: Record<string, string> = { appointment: "Rendez-vous", callback: "Rappel", ceremony: "Sacrement / célébration", other: "Autre" };
const PS: Record<string, string> = { new: "reçue", scheduled: "planifiée", done: "traitée", cancelled: "annulée" };
const MODULES: [string, string][] = [["home", "Accueil"], ["live", "Direct"], ["radio", "Radio"], ["reading", "Lecture du jour"], ["prayer", "Prière"],
  ["events", "Calendrier"], ["groups", "Groupes"], ["teachings", "Homélies et catéchèse"], ["songs", "Chants"], ["news", "Actualités"], ["bible", "Bible"],
  ["requests", "Intentions de prière"], ["pastoral", "Assistance pastorale"], ["shop", "Boutique"], ["donations", "Dons"]];

type Tab = { key: string; label: string; icon: string; badge?: number };
const ROLE: Record<string, string> = { church_admin: "Administrateur", pastor: "Prêtre / curé", media: "Équipe média", moderator: "Modérateur", treasurer: "Trésorier", member: "Fidèle" };
const I = {
  home: "M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z", book: "M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 19a2 2 0 0 1 2-2h13",
  bell: "M6 9a6 6 0 1 1 12 0c0 6 2 7 2 7H4s2-1 2-7M10 20a2 2 0 0 0 4 0", cal: "M5 5h14a1 1 0 0 1 1 1v14H4V6a1 1 0 0 1 1-1zM4 10h16M8 3v4M16 3v4",
  users: "M16 20v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M9.5 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M21 20v-1a4 4 0 0 0-3-3.9M15.5 4.2a3.5 3.5 0 0 1 0 6.6",
  video: "M3 6h12a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H3zM16 10l5-3v10l-5-3", send: "M21 3 3 10l7 3 3 7zM10 13l11-10", shield: "M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z",
  heart: "M12 20s-8-4.7-8-10.5A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8 2.5C20 15.300 12 20 12 20z", bag: "M5 8h14l-1 12H6zM9 8a3 3 0 0 1 6 0", gear: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6M19 12a7 7 0 0 0-.1-1.2l2-1.5-2-3.5-2.3 1a7 7 0 0 0-2-1.2L14.300 3h-4l-.3 2.600a7 7 0 0 0-2 1.200l-2.300-1-2 3.500 2 1.500a7 7 0 0 0 0 2.400l-2 1.500 2 3.500 2.300-1a7 7 0 0 0 2 1.200l.3 2.600h4l.3-2.600a7 7 0 0 0 2-1.200l2.300 1 2-3.500-2-1.500c.1-.4.100-.8.100-1.200",
};
function Icon({ d }: { d: string }) { return <svg className="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>; }
function Overview({ me, stats, go, tabs }: { me: Me; tabs: Tab[]; stats: { annonces: number; evenements: number; medias: number; demandes: number; signalements: number }; go: (t: string) => void }) {
  const first = me.user.displayName.trim().split(/\s+/)[0];
  const cards: [string, number, string, string][] = [["Annonces publiées", stats.annonces, "annonces", "#4f46e5"], ["Événements à venir", stats.evenements, "evenements", "#0891b2"], ["Médias publiés", stats.medias, "medias", "#7c3aed"], ["Demandes à traiter", stats.demandes, "demandes", "#db2777"]];
  return (<>
    <section className="hero"><h2>Bonjour {first} 👋</h2><p>Voici l'essentiel de votre paroisse. Toutes les sections sont sur cette page : touchez un bouton pour y aller.</p></section>
    <div className="stats">{cards.map(([l, n, k, c]) => <button key={k} className="stat" onClick={() => go(k)} style={{ ["--c" as string]: c }}><span>{l}</span><strong>{n}</strong></button>)}</div>
    <nav className="launcher" aria-label="Sections">{tabs.filter((t) => t.key !== "accueil").map((t) => <button key={t.key} className="tile" onClick={() => go(t.key)}><span className="tico"><Icon d={t.icon} />{t.badge ? <span className="pill">{t.badge}</span> : null}</span><span>{t.label}</span></button>)}</nav>
  </>);
}

export default function Dashboard() {
  const [me, setMe] = useState<Me | null>(null); const [cfg, setCfg] = useState<Cfg | null>(null); const [anns, setAnns] = useState<Ann[]>([]); const [evs, setEvs] = useState<Ev[]>([]); const [grps, setGrps] = useState<Grp[]>([]); const [meds, setMeds] = useState<Med[]>([]);
  const [box, setBox] = useState<{ prayer: PrayerReq[]; pastoral: PastoralReq[] } | null>(null); const [dels, setDels] = useState<DelReq[]>([]); const [replies, setReplies] = useState<Record<string, string>>({});
  const [camps, setCamps] = useState<Camp[]>([]); const [reps, setReps] = useState<Rep[]>([]); const [sans, setSans] = useState<San[]>([]);
  const [regs, setRegs] = useState<{ id: string; list: { displayName: string; email: string }[] } | null>(null);
  const [week, setWeek] = useState<{ date: string; reference: string; source: string; status: string; context: { line: string; title: string } | null }[]>([]); const [msg, setMsg] = useState(""); const [err, setErr] = useState(""); 
  const can = (p: string) => !!me?.permissions.includes(p);
  // Ouvert depuis l'application (?app=1) : on ne « quitte » pas, ce qui fermerait aussi la session de l'app.
  const [inApp, setInApp] = useState(false);
  useEffect(() => { setInApp(new URLSearchParams(location.search).get("app") === "1"); }, []);

  const load = useCallback(async () => {
    try {
      const m = await api<Me>("/api/auth/me"); setMe(m);
      setCfg(await api<Cfg>("/api/config"));
      const q = m.permissions.includes("content.write") ? "?all=1" : "";
      setAnns(await api<Ann[]>("/api/announcements" + q));
      if (m.permissions.includes("requests.read")) setBox(await api("/api/admin/requests"));
      if (m.permissions.includes("members.manage")) setDels(await api<DelReq[]>("/api/admin/deletion-requests"));
      if (m.permissions.includes("media.write")) setMeds(await api<Med[]>("/api/media?all=1"));
      if (m.permissions.includes("moderation.write")) { setReps(await api<Rep[]>("/api/admin/moderation/reports")); setSans(await api<San[]>("/api/admin/moderation/sanctions")); }
      if (m.permissions.includes("content.write")) {
        const from = new Date(), to = new Date(Date.now() + 31 * 86400_000);
        const iso = (d: Date) => d.toISOString().slice(0, 10);
        setWeek((await api<{ readings: typeof week }>(`/api/admin/daily?from=${iso(from)}&to=${iso(to)}`)).readings);
      }
      if (m.permissions.includes("content.write")) { setCamps(await api<Camp[]>("/api/admin/notifications")); setEvs(await api<Ev[]>("/api/events" + q)); setGrps(await api<Grp[]>("/api/groups" + q)); }
    } catch (x) { if ((x as { status?: number }).status === 401) location.href = "/login"; else setErr((x as Error).message); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setErr(""); setMsg("");
    try { await fn(); setMsg(ok); await load(); } catch (x) { setErr((x as Error).message); }
  };
  const syncAelf = async (refresh: boolean) => {
    setErr(""); setMsg("");
    try {
      const r = await api<{ enabled: boolean; imported: number; skipped: number; failed: number }>("/api/admin/daily/sync", { method: "POST", body: JSON.stringify({ refresh }) });
      setMsg(!r.enabled ? "La synchronisation AELF est désactivée sur ce serveur (AELF_SYNC=0)." : `AELF : ${r.imported} jour(s) importé(s), ${r.skipped} déjà présent(s)${r.failed ? `, ${r.failed} échec(s) — réessayez dans un moment` : ""}.`);
      await load();
    } catch (x) { setErr((x as Error).message); }
  };
  if (!me || !cfg) return <main className="auth"><p>{err || "Chargement…"}</p></main>;
  const newReq = (box?.pastoral.filter((r) => r.status === "new").length ?? 0) + (box?.prayer.filter((r) => r.status === "new").length ?? 0);
  const stats = { annonces: anns.filter((a) => a.status === "published").length, evenements: evs.filter((e) => e.status === "published" && new Date(e.startsAt) > new Date()).length, medias: meds.filter((m) => m.status === "published").length, demandes: newReq, signalements: reps.length };
  const tabs: Tab[] = ([
    { key: "accueil", label: "Tableau de bord", icon: I.home, show: true },
    { key: "lecture", label: "Lecture et prière du jour", icon: I.book, show: can("content.write") },
    { key: "prieres", label: "Bibliothèque de prières", icon: I.heart, show: can("content.write") },
    { key: "annonces", label: "Annonces", icon: I.bell, show: true },
    { key: "evenements", label: "Événements", icon: I.cal, show: can("content.write") },
    { key: "groupes", label: "Groupes et ministères", icon: I.users, show: can("content.write") },
    { key: "medias", label: "Direct, radio et médias", icon: I.video, show: can("media.write") },
    { key: "notifications", label: "Notifications", icon: I.send, show: can("content.write") },
    { key: "moderation", label: "Modération du chat", icon: I.shield, show: can("moderation.write"), badge: stats.signalements },
    { key: "demandes", label: "Demandes pastorales", icon: I.heart, show: (can("requests.read") && !!box) || can("members.manage"), badge: stats.demandes },
    { key: "messes", label: "Intentions de messe", icon: I.cal, show: can("requests.read") },
    { key: "membres", label: "Équipe et membres", icon: I.users, show: can("members.manage") },
    { key: "boutique", label: "Boutique et dons", icon: I.bag, show: ["shop.write", "payments.verify", "finance.read"].some(can) },
    { key: "reglages", label: "Réglages", icon: I.gear, show: can("church.manage") },
  ] as (Tab & { show: boolean })[]).filter((t) => t.show);

  const vis = (k: string) => tabs.some((t) => t.key === k);
  const go = (k: string) => document.getElementById("sec-" + k)?.scrollIntoView({ behavior: "smooth", block: "start" });
  const Sec = ({ k }: { k: string }) => { const t = tabs.find((x) => x.key === k); return t ? <h1 className="sec" id={"sec-" + k}>{t.label}{t.badge ? <span className="pill">{t.badge}</span> : null}</h1> : null; };

  return (
    <div className="shell">
      <main className="content">
        <header className="top">
          <img className="logo" src="/logo.jpg" alt="" width={44} height={44} /><div style={{ flex: 1 }}><strong>{cfg.name}</strong><br /><small className="muted">Espace d'administration</small></div>
          <span className="avatar">{me.user.displayName.trim().charAt(0).toUpperCase()}</span><div><strong>{me.user.displayName}</strong><br /><small className="muted">{ROLE[me.role] ?? me.role}</small></div>
          {inApp
            ? <a className="btn btn-ghost btn-sm" href="/app/">Retour à l'app</a>
            : <button className="btn btn-ghost btn-sm" onClick={async () => { await api("/api/auth/logout", { method: "POST", body: "{}" }); location.href = "/login"; }}>Quitter</button>}
        </header>
        {err && <div role="alert" className="alert alert-err">{err}</div>}
        {msg && <div role="status" className="alert alert-ok">{msg}</div>}
        <button className="totop" aria-label="Retour aux boutons" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}>↑ Menu</button>
        <Overview me={me} stats={stats} go={go} tabs={tabs} />
      <Sec k="lecture" />
      {vis("lecture") && <>
      {can("content.write") && <section className="card">
        <h2>Lectures de la messe (AELF)</h2>
        <p className="muted">Les lectures du jour et des 30 jours suivants sont importées automatiquement chaque jour depuis le lectionnaire de l'AELF : 1re lecture, psaume et évangile en semaine, avec la 2e lecture les dimanches et fêtes. Une lecture saisie à la main n'est jamais écrasée.</p>
        <div className="actions"><button className="btn" onClick={() => void syncAelf(false)}>Synchroniser maintenant</button><button className="btn btn-ghost" onClick={() => void syncAelf(true)}>Tout réimporter (lectures AELF seulement)</button></div>
        {week.length === 0 ? <p className="muted" style={{ marginTop: 12 }}>Aucune lecture programmée pour les 30 prochains jours.</p> : week.map((w) => (
          <div key={w.date} className="row"><strong>{new Date(w.date + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })}</strong> <em>{w.status === "published" ? "publiée" : "brouillon"}</em>
            {w.context && <div className="muted">{w.context.line}{w.context.title ? ` — ${w.context.title}` : ""}</div>}
            <div>{w.reference}</div></div>))}
      </section>}
      {can("content.write") && <PrayerPlanner api={api} run={run} />}
      {can("content.write") && <DailyForm onSave={(kind, date, b) => run(() => api(`/api/admin/daily/${kind}/${date}`, { method: "PUT", body: JSON.stringify(b) }), kind === "reading" ? "Lecture enregistrée." : "Prière enregistrée.")} />}
      </>}
      <Sec k="prieres" />
      {vis("prieres") && can("content.write") && <PrayersPanel api={api} run={run} />}
      <Sec k="messes" />
      {vis("messes") && <MassPanel api={api} run={run} />}
      <Sec k="membres" />
      {vis("membres") && can("members.manage") && me && <MembersPanel api={api} run={run} mine={me.permissions} />}
      <Sec k="annonces" />
      {vis("annonces") && <>
      {can("content.write") && <AnnouncementForm onCreate={(b) => run(() => api("/api/announcements", { method: "POST", body: JSON.stringify(b) }), "Annonce enregistrée.")} />}
      <section className="card">
        <h2>Annonces</h2>
        {anns.length === 0 && <p>Aucune annonce.</p>}
        {anns.map((a) => (
          <div key={a.id} className="row">
            <strong>{a.urgent ? "⚠ " : ""}{a.title}</strong> <em>({STATUS[a.status] ?? a.status})</em>
            <div style={{ whiteSpace: "pre-wrap" }}>{a.body}</div>
            {can("content.write") && <div className="actions">
              {a.status !== "published" && <button className="btn btn-ghost btn-sm" onClick={() => run(() => api(`/api/announcements/${a.id}`, { method: "PATCH", body: JSON.stringify({ status: "published" }) }), "Publiée.")}>Publier</button>}
              {a.status !== "archived" && <button className="btn btn-ghost btn-sm" onClick={() => run(() => api(`/api/announcements/${a.id}`, { method: "PATCH", body: JSON.stringify({ status: "archived" }) }), "Archivée.")}>Archiver</button>}
            </div>}
          </div>
        ))}
      </section>

      </>}
      <Sec k="evenements" />
      {vis("evenements") && <>
      {can("content.write") && <EventForm onCreate={(b) => run(() => api("/api/events", { method: "POST", body: JSON.stringify(b) }), "Événement enregistré.")} />}
      {can("content.write") && <section className="card">
        <h2>Événements</h2>
        {evs.length === 0 && <p>Aucun événement.</p>}
        {evs.map((e) => (
          <div key={e.id} className="row">
            <strong>{e.title}</strong> <em>({EV_STATUS[e.status] ?? e.status})</em> — {new Date(e.startsAt).toLocaleString("fr-FR")}{e.location ? ` — ${e.location}` : ""}
            <div>{e.registrationOpen ? `Inscriptions ouvertes : ${e.registeredCount}${e.capacity ? ` / ${e.capacity}` : ""}` : "Inscriptions fermées"}</div>
            <div className="actions">
              {e.status !== "published" && <button className="btn btn-ghost btn-sm" onClick={() => run(() => api(`/api/events/${e.id}`, { method: "PATCH", body: JSON.stringify({ status: "published" }) }), "Publié.")}>Publier</button>}
              {e.status === "published" && <button className="btn btn-ghost btn-sm" onClick={() => run(() => api(`/api/events/${e.id}`, { method: "PATCH", body: JSON.stringify({ status: "cancelled" }) }), "Événement annulé.")}>Annuler l'événement</button>}
              <button className="btn btn-ghost btn-sm" onClick={() => run(() => api(`/api/events/${e.id}`, { method: "PATCH", body: JSON.stringify({ registrationOpen: !e.registrationOpen }) }), "Inscriptions mises à jour.")}>{e.registrationOpen ? "Fermer" : "Ouvrir"} les inscriptions</button>
              <button className="btn btn-ghost btn-sm" onClick={async () => setRegs({ id: e.id, list: await api(`/api/events/${e.id}/registrations`) })}>Voir les inscrits</button>
            </div>
            {regs?.id === e.id && <ul>{regs.list.length === 0 ? <li>Aucun inscrit.</li> : regs.list.map((r) => <li key={r.email}>{r.displayName} — {r.email}</li>)}</ul>}
          </div>
        ))}
      </section>}
      </>}
      <Sec k="groupes" />
      {vis("groupes") && <>
      {can("content.write") && <GroupForm onCreate={(b) => run(() => api("/api/groups", { method: "POST", body: JSON.stringify(b) }), "Groupe enregistré.")} />}
      {can("content.write") && <section className="card">
        <h2>Groupes et ministères</h2>
        {grps.length === 0 && <p>Aucun groupe.</p>}
        {grps.map((g) => (
          <div key={g.id} className="row">
            <strong>{g.name}</strong> <em>({g.kind === "ministry" ? "ministère" : "groupe"}, {STATUS[g.status] ?? g.status})</em>{g.schedule ? ` — ${g.schedule}` : ""}
            <div className="actions">
              {g.status !== "published" && <button className="btn btn-ghost btn-sm" onClick={() => run(() => api(`/api/groups/${g.id}`, { method: "PATCH", body: JSON.stringify({ status: "published" }) }), "Publié.")}>Publier</button>}
              {g.status !== "archived" && <button className="btn btn-ghost btn-sm" onClick={() => run(() => api(`/api/groups/${g.id}`, { method: "PATCH", body: JSON.stringify({ status: "archived" }) }), "Archivé.")}>Archiver</button>}
            </div>
          </div>
        ))}
      </section>}

      </>}
      <Sec k="medias" />
      {can("media.write") && <div><LiveAudioPanel api={api} run={run} /></div>}
      {can("media.write") && vis("medias") && <LiveVideoPanel api={api} run={run} />}
      {vis("medias") && <>
      {can("media.write") && <MediaForm onCreate={(b) => run(() => api("/api/media", { method: "POST", body: JSON.stringify(b) }), "Média enregistré.")} />}
      {can("media.write") && <section className="card">
        <h2>Médias</h2>
        {meds.length === 0 && <p>Aucun média.</p>}
        {meds.map((x) => (
          <div key={x.id} className="row">
            <strong>{x.title}</strong> <em>({KIND[x.kind] ?? x.kind}, {STATUS[x.status] ?? x.status}{x.liveStatus ? `, direct : ${LIVE[x.liveStatus] ?? x.liveStatus}` : ""})</em>
            <div className="muted">Droits : {x.rights}</div>
            <div className="actions">
              {x.status !== "published" && <button className="btn btn-ghost btn-sm" onClick={() => run(() => api(`/api/media/${x.id}`, { method: "PATCH", body: JSON.stringify({ status: "published" }) }), "Publié.")}>Publier</button>}
              {x.kind === "live" && x.liveStatus !== "live" && <button className="btn btn-ghost btn-sm" onClick={() => run(() => api(`/api/media/${x.id}`, { method: "PATCH", body: JSON.stringify({ liveStatus: "live", status: "published" }) }), "Direct démarré.")}>Passer en direct</button>}
              {x.kind === "live" && x.liveStatus === "live" && <button className="btn btn-ghost btn-sm" onClick={() => run(() => api(`/api/media/${x.id}`, { method: "PATCH", body: JSON.stringify({ liveStatus: "ended" }) }), "Direct terminé.")}>Terminer le direct</button>}
              {x.status !== "archived" && <button className="btn btn-ghost btn-sm" onClick={() => run(() => api(`/api/media/${x.id}`, { method: "PATCH", body: JSON.stringify({ status: "archived" }) }), "Archivé.")}>Archiver</button>}
            </div>
          </div>
        ))}
      </section>}

      </>}
      <Sec k="notifications" />
      {vis("notifications") && <AutoNotifyPanel />}
      {vis("notifications") && <>
      {can("content.write") && <CampaignForm events={evs} onCreate={(b) => run(() => api("/api/admin/notifications", { method: "POST", body: JSON.stringify(b) }), "Notification enregistrée.")} />}
      {can("content.write") && <section className="card">
        <h2>Notifications</h2>
        <p className="muted">Les notifications apparaissent toujours dans l'app. Le push sur les téléphones exige que l'église ait fourni ses identifiants Firebase (voir DEPLOYMENT.md).</p>
        {camps.length === 0 && <p>Aucune notification.</p>}
        {camps.map((c) => (
          <div key={c.id} className="row">
            <strong>{c.title}</strong> <em>({NCAT[c.category] ?? c.category}, {NST[c.status] ?? c.status}{c.scheduledAt && c.status === "scheduled" ? ` le ${new Date(c.scheduledAt).toLocaleString("fr-FR")}` : ""})</em>
            <div className="muted">{c.body}</div>
            {c.status === "sent" && <div className="muted">Push : {c.recipients} appareil(s), {c.delivered} remis, {c.failed} échec(s), {c.invalidTokens} jeton(s) invalide(s)</div>}
            <div className="actions">
              {(c.status === "draft" || c.status === "scheduled") && <button className="btn btn-ghost btn-sm" onClick={() => run(() => api(`/api/admin/notifications/${c.id}/send`, { method: "POST", body: "{}" }), "Notification envoyée.")}>Envoyer maintenant</button>}
              {(c.status === "draft" || c.status === "scheduled") && <button className="btn btn-ghost btn-sm" onClick={() => run(() => api(`/api/admin/notifications/${c.id}/cancel`, { method: "POST", body: "{}" }), "Annulée.")}>Annuler</button>}
            </div>
          </div>
        ))}
      </section>}

      </>}
      <Sec k="moderation" />
      {vis("moderation") && <>
      {can("moderation.write") && <section className="card">
        <h2>Modération du chat</h2>
        {reps.length === 0 && <p>Aucun signalement en attente.</p>}
        {reps.map((r) => (
          <div key={r.id} className="row">
            <strong>{r.authorName}</strong> : « {r.body} »
            <div className="muted">Motif : {r.reason}{r.details ? ` — ${r.details}` : ""} ({r.reportCount} signalement(s))</div>
            <div className="actions">
              <button className="btn btn-ghost btn-sm" onClick={() => run(() => api(`/api/admin/moderation/reports/${r.id}`, { method: "POST", body: JSON.stringify({ action: "hide" }) }), "Message masqué.")}>Masquer</button>
              <button className="btn btn-ghost btn-sm" onClick={() => run(() => api(`/api/admin/moderation/reports/${r.id}`, { method: "POST", body: JSON.stringify({ action: "hide", sanction: { kind: "mute", hours: 24, reason: r.reason } }) }), "Masqué, auteur en lecture seule 24 h.")}>Masquer + lecture seule 24 h</button>
              <button className="btn btn-ghost btn-sm" onClick={() => { if (confirm(`Bannir ${r.authorName} du chat ?`)) void run(() => api(`/api/admin/moderation/reports/${r.id}`, { method: "POST", body: JSON.stringify({ action: "hide", sanction: { kind: "ban", hours: null, reason: r.reason } }) }), "Masqué, auteur banni."); }}>Masquer + bannir</button>
              <button className="btn btn-ghost btn-sm" onClick={() => run(() => api(`/api/admin/moderation/reports/${r.id}`, { method: "POST", body: JSON.stringify({ action: "dismiss" }) }), "Signalement rejeté.")}>Rejeter</button>
            </div>
          </div>
        ))}
        <h3>Sanctions en cours</h3>
        {sans.length === 0 && <p>Aucune.</p>}
        {sans.map((x) => (
          <div key={x.id} className="row">
            {x.displayName} — {x.kind === "ban" ? "banni" : "lecture seule"}{x.expiresAt ? ` jusqu'au ${new Date(x.expiresAt).toLocaleString("fr-FR")}` : " (sans limite)"} — {x.reason}{" "}
            <button className="btn btn-ghost btn-sm" onClick={() => run(() => api(`/api/admin/moderation/sanctions/${x.id}`, { method: "DELETE", body: "{}" }), "Sanction levée.")}>Lever</button>
          </div>
        ))}
      </section>}

      </>}
      <Sec k="demandes" />
      {vis("demandes") && <>
      {can("requests.read") && box && <section className="card">
        <h2>Demandes confidentielles</h2>
        <p className="muted">Visible uniquement par les personnes autorisées. Chaque consultation est enregistrée. Ne copiez pas ces informations hors de l'église.</p>
        <h3>Demandes pastorales</h3>
        {box.pastoral.length === 0 && <p>Aucune demande en cours.</p>}
        {box.pastoral.map((r) => (
          <div key={r.id} className="row">
            <strong>{PK[r.kind] ?? r.kind} — {r.subject}</strong> <em>({PS[r.status] ?? r.status})</em> — {r.displayName} ({r.email})
            <div style={{ whiteSpace: "pre-wrap" }}>{r.message}</div>
            <div className="muted">Contact : {r.contactPreference === "app" ? "via l'application" : `${r.contactPreference} ${r.contactValue}`}</div>
            <textarea style={{ minHeight: 50 }} placeholder="Réponse visible par la personne" value={replies[r.id] ?? r.response} onChange={(e) => setReplies({ ...replies, [r.id]: e.target.value })} aria-label="Réponse" />
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button className="btn btn-ghost btn-sm" onClick={() => run(() => api(`/api/pastoral-requests/${r.id}`, { method: "PATCH", body: JSON.stringify({ status: "scheduled", response: replies[r.id] ?? r.response }) }), "Planifiée.")}>Planifier / répondre</button>
              <button className="btn btn-ghost btn-sm" onClick={() => run(() => api(`/api/pastoral-requests/${r.id}`, { method: "PATCH", body: JSON.stringify({ status: "done", response: replies[r.id] ?? r.response }) }), "Traitée.")}>Marquer traitée</button>
            </div>
          </div>
        ))}
        <h3>Intentions de prière</h3>
        {box.prayer.length === 0 && <p>Aucune intention.</p>}
        {box.prayer.map((p) => (
          <div key={p.id} className="row">
            <div style={{ whiteSpace: "pre-wrap" }}>{p.body}</div>
            <div className="muted">{p.displayName} — {p.sharePublic ? `sur le mur de prière (${p.moderation === "approved" ? "visible" : "retirée"})` : "privée"}</div>
            <div className="actions">
              {p.status === "new" && <button className="btn btn-ghost btn-sm" onClick={() => run(() => api(`/api/prayer-requests/${p.id}`, { method: "PATCH", body: JSON.stringify({ status: "prayed" }) }), "Marquée priée.")}>Priée</button>}
              {p.sharePublic && p.moderation === "approved" && <button className="btn btn-ghost btn-sm" onClick={() => run(() => api(`/api/prayer-requests/${p.id}`, { method: "PATCH", body: JSON.stringify({ moderation: "rejected" }) }), "Retirée du mur.")}>Retirer du mur</button>}
              {p.sharePublic && p.moderation === "rejected" && <button className="btn btn-ghost btn-sm" onClick={() => run(() => api(`/api/prayer-requests/${p.id}`, { method: "PATCH", body: JSON.stringify({ moderation: "approved" }) }), "Remise sur le mur.")}>Remettre sur le mur</button>}
              <button className="btn btn-ghost btn-sm" onClick={() => run(() => api(`/api/prayer-requests/${p.id}`, { method: "PATCH", body: JSON.stringify({ status: "archived" }) }), "Archivée.")}>Archiver</button>
            </div>
            {p.sharePublic && <PrayerComments api={api} run={run} requestId={p.id} />}
          </div>
        ))}
      </section>}
      {can("members.manage") && <section className="card">
        <h2>Demandes de suppression de compte</h2>
        {dels.length === 0 && <p>Aucune demande.</p>}
        {dels.map((d) => (
          <div key={d.id} className="row">
            <strong>{d.displayName}</strong> ({d.email}){d.reason ? ` — ${d.reason}` : ""}
            <div className="actions">
              <button className="btn btn-ghost btn-sm" onClick={() => { if (confirm(`Supprimer définitivement les données de ${d.displayName} ?`)) void run(() => api(`/api/admin/deletion-requests/${d.id}`, { method: "POST", body: JSON.stringify({ decision: "process" }) }), "Données supprimées."); }}>Supprimer ses données</button>
              <button className="btn btn-ghost btn-sm" onClick={() => run(() => api(`/api/admin/deletion-requests/${d.id}`, { method: "POST", body: JSON.stringify({ decision: "reject" }) }), "Demande refusée.")}>Refuser</button>
            </div>
          </div>
        ))}
      </section>}

      </>}
      <Sec k="boutique" />
      {vis("boutique") && <>
      <ShopPanel perms={me.permissions} />

      </>}
      <Sec k="reglages" />
      {vis("reglages") && <>
      {can("church.manage") && <SettingsForm cfg={cfg} onSave={(b) => run(() => api("/api/admin/settings", { method: "PUT", body: JSON.stringify(b) }), "Réglages enregistrés.")} />}
      </>}
      </main>
    </div>
  );
}

function AnnouncementForm({ onCreate }: { onCreate: (b: object) => void }) {
  const [title, setTitle] = useState(""); const [body, setBody] = useState(""); const [urgent, setUrgent] = useState(false);
  return (
    <form className="card" onSubmit={(e) => { e.preventDefault(); onCreate({ title, body, urgent, status: "draft" }); setTitle(""); setBody(""); setUrgent(false); }}>
      <h2>Nouvelle annonce</h2>
      <input placeholder="Titre" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} required aria-label="Titre" />
      <textarea style={{ minHeight: 90 }} placeholder="Texte" value={body} onChange={(e) => setBody(e.target.value)} aria-label="Texte" />
      <label><input type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} /> Urgente</label>{" "}
      <button className="btn" type="submit">Enregistrer en brouillon</button>
    </form>
  );
}

function SettingsForm({ cfg, onSave }: { cfg: Cfg; onSave: (b: object) => void }) {
  const [name, setName] = useState(cfg.name);
  const [primary, setPrimary] = useState(cfg.theme.primary ?? "#0b3d91"); const [secondary, setSecondary] = useState(cfg.theme.secondary ?? "#d4a017");
  const [mods, setMods] = useState<string[]>(cfg.enabledModules); const [regOpen, setRegOpen] = useState(cfg.registrationOpen !== false);
  const toggle = (m: string) => setMods((x) => (x.includes(m) ? x.filter((y) => y !== m) : [...x, m]));
  return (
    <form className="card" onSubmit={(e) => { e.preventDefault(); onSave({ name, theme: { primary, secondary, mode: "system" }, enabledModules: mods, registrationOpen: regOpen }); }}>
      <h2>Réglages de l'application</h2>
      <label>Nom de l'église<input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} required /></label>
      <label>Couleur principale <input type="color" value={primary} onChange={(e) => setPrimary(e.target.value)} /></label>{" "}
      <label>Couleur secondaire <input type="color" value={secondary} onChange={(e) => setSecondary(e.target.value)} /></label>
      <fieldset style={{ margin: "12px 0" }}><legend>Rubriques visibles dans l'application</legend>
        {MODULES.map(([k, l]) => <label key={k} style={{ display: "inline-block", marginRight: 14 }}><input type="checkbox" checked={mods.includes(k)} onChange={() => toggle(k)} /> {l}</label>)}
      </fieldset>
      <label style={{ display: "block", margin: "12px 0" }}><input type="checkbox" checked={regOpen} onChange={(e) => setRegOpen(e.target.checked)} /> Les fidèles peuvent créer leur compte eux-mêmes dans l'application (rôle « membre » uniquement)</label>
      <button className="btn" type="submit" disabled={mods.length === 0}>Enregistrer</button>
    </form>
  );
}

function DailyForm({ onSave }: { onSave: (kind: "reading" | "prayer", date: string, body: object) => void }) {
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [r, setR] = useState({ reference: "", translation: "", source: "", body: "", meditation: "", commentary: "", commentaryAuthor: "" });
  const [p, setP] = useState({ title: "", body: "" });
  const [publish, setPublish] = useState(false);
  const status = publish ? "published" : "draft";
  const set = (k: keyof typeof r) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setR({ ...r, [k]: e.target.value });
  return (
    <section className="card">
      <h2>Lecture et prière du jour</h2>
      <label>Date <input style={{ width: "auto" }} type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></label>
      <form onSubmit={(e) => { e.preventDefault(); onSave("reading", date, { ...r, status }); }}>
        <h3>Lecture biblique</h3>
        <input placeholder="Référence (ex. Jean 3, 16-18)" value={r.reference} onChange={set("reference")} required aria-label="Référence" />
        <input placeholder="Traduction (obligatoire)" value={r.translation} onChange={set("translation")} required aria-label="Traduction" />
        <input placeholder="Source / licence du texte (obligatoire)" value={r.source} onChange={set("source")} required aria-label="Source" />
        <textarea style={{ minHeight: 110 }} placeholder="Texte de la lecture" value={r.body} onChange={set("body")} required aria-label="Texte de la lecture" />
        <textarea style={{ minHeight: 70 }} placeholder="Méditation" value={r.meditation} onChange={set("meditation")} aria-label="Méditation" />
        <textarea style={{ minHeight: 70 }} placeholder="Commentaire / méditation" value={r.commentary} onChange={set("commentary")} aria-label="Commentaire" />
        <input placeholder="Auteur du commentaire" value={r.commentaryAuthor} onChange={set("commentaryAuthor")} aria-label="Auteur du commentaire" />
        <button className="btn" type="submit">Enregistrer la lecture</button>
      </form>
      <form onSubmit={(e) => { e.preventDefault(); onSave("prayer", date, { ...p, status }); }} style={{ marginTop: 20 }}>
        <h3>Prière du jour</h3>
        <input placeholder="Titre" value={p.title} onChange={(e) => setP({ ...p, title: e.target.value })} required aria-label="Titre de la prière" />
        <textarea style={{ minHeight: 90 }} placeholder="Texte de la prière" value={p.body} onChange={(e) => setP({ ...p, body: e.target.value })} required aria-label="Texte de la prière" />
        <button className="btn" type="submit">Enregistrer la prière</button>
      </form>
      <p><label><input type="checkbox" checked={publish} onChange={(e) => setPublish(e.target.checked)} /> Publier (visible dans l'application) — sinon enregistré en brouillon</label></p>
    </section>
  );
}

function EventForm({ onCreate }: { onCreate: (b: object) => void }) {
  const [f, setF] = useState({ title: "", description: "", location: "", startsAt: "", endsAt: "", capacity: "", registrationOpen: false });
  return (
    <form className="card" onSubmit={(e) => {
      e.preventDefault();
      onCreate({ title: f.title, description: f.description, location: f.location, startsAt: new Date(f.startsAt).toISOString(),
        endsAt: f.endsAt ? new Date(f.endsAt).toISOString() : null, capacity: f.capacity ? Number(f.capacity) : null, registrationOpen: f.registrationOpen, status: "draft" });
      setF({ title: "", description: "", location: "", startsAt: "", endsAt: "", capacity: "", registrationOpen: false });
    }}>
      <h2>Nouvel événement</h2>
      <input placeholder="Titre" value={f.title} maxLength={200} onChange={(e) => setF({ ...f, title: e.target.value })} required aria-label="Titre de l'événement" />
      <textarea style={{ minHeight: 70 }} placeholder="Description" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} aria-label="Description de l'événement" />
      <input placeholder="Lieu" value={f.location} maxLength={300} onChange={(e) => setF({ ...f, location: e.target.value })} aria-label="Lieu" />
      <label>Début <input style={{ width: "auto" }} type="datetime-local" value={f.startsAt} onChange={(e) => setF({ ...f, startsAt: e.target.value })} required /></label>{" "}
      <label>Fin <input style={{ width: "auto" }} type="datetime-local" value={f.endsAt} onChange={(e) => setF({ ...f, endsAt: e.target.value })} /></label>{" "}
      <label>Places <input style={{ width: 110 }} type="number" min={1} placeholder="illimité" value={f.capacity} onChange={(e) => setF({ ...f, capacity: e.target.value })} /></label>
      <p><label><input type="checkbox" checked={f.registrationOpen} onChange={(e) => setF({ ...f, registrationOpen: e.target.checked })} /> Ouvrir les inscriptions</label></p>
      <button className="btn" type="submit">Enregistrer en brouillon</button>
    </form>
  );
}

function GroupForm({ onCreate }: { onCreate: (b: object) => void }) {
  const [f, setF] = useState({ name: "", kind: "group", description: "", schedule: "", location: "", contact: "" });
  return (
    <form className="card" onSubmit={(e) => { e.preventDefault(); onCreate({ ...f, status: "draft" }); setF({ name: "", kind: "group", description: "", schedule: "", location: "", contact: "" }); }}>
      <h2>Nouveau groupe ou ministère</h2>
      <input placeholder="Nom" value={f.name} maxLength={150} onChange={(e) => setF({ ...f, name: e.target.value })} required aria-label="Nom du groupe" />
      <label>Type <select style={{ width: "auto" }} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="group">Groupe</option><option value="ministry">Ministère</option></select></label>
      <textarea style={{ minHeight: 70 }} placeholder="Description" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} aria-label="Description du groupe" />
      <input placeholder="Horaire (ex. Jeudi 18 h 30)" value={f.schedule} maxLength={300} onChange={(e) => setF({ ...f, schedule: e.target.value })} aria-label="Horaire" />
      <input placeholder="Lieu" value={f.location} maxLength={300} onChange={(e) => setF({ ...f, location: e.target.value })} aria-label="Lieu du groupe" />
      <input placeholder="Contact public (choisi par l'église)" value={f.contact} maxLength={300} onChange={(e) => setF({ ...f, contact: e.target.value })} aria-label="Contact" />
      <button className="btn" type="submit">Enregistrer en brouillon</button>
    </form>
  );
}

function MediaForm({ onCreate }: { onCreate: (b: object) => void }) {
  const empty = { kind: "teaching", mediaType: "video", title: "", speaker: "", description: "", playbackUrl: "", rights: "", scheduledAt: "" };
  const [f, setF] = useState(empty);
  return (
    <form className="card" onSubmit={(e) => {
      e.preventDefault();
      onCreate({ kind: f.kind, mediaType: f.mediaType, title: f.title, speaker: f.speaker, description: f.description, playbackUrl: f.playbackUrl, rights: f.rights,
        ...(f.kind === "live" ? { liveStatus: "scheduled", scheduledAt: f.scheduledAt ? new Date(f.scheduledAt).toISOString() : null } : {}), status: "draft" });
      setF(empty);
    }}>
      <h2>Nouveau média</h2>
      <p className="muted">Collez soit un lien YouTube (vidéo ou direct YouTube Live, y compris depuis OBS ou une régie qui émet vers YouTube), soit une adresse de lecture https (flux HLS ou fichier mp4/mp3). Ne collez jamais de clé de diffusion ici.</p>
      <label>Type <select style={{ width: "auto" }} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="teaching">Enseignement / replay</option><option value="live">Direct</option><option value="radio">Radio</option></select></label>{" "}
      <label>Format <select style={{ width: "auto" }} value={f.mediaType} onChange={(e) => setF({ ...f, mediaType: e.target.value })}><option value="video">Vidéo</option><option value="audio">Audio</option></select></label>
      <input placeholder="Titre" value={f.title} maxLength={200} onChange={(e) => setF({ ...f, title: e.target.value })} required aria-label="Titre du média" />
      <input placeholder="Orateur" value={f.speaker} maxLength={200} onChange={(e) => setF({ ...f, speaker: e.target.value })} aria-label="Orateur" />
      <textarea style={{ minHeight: 60 }} placeholder="Description" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} aria-label="Description du média" />
      <input type="url" pattern="https://.*" placeholder="Lien YouTube ou adresse de lecture (https://…)" value={f.playbackUrl} onChange={(e) => setF({ ...f, playbackUrl: e.target.value })} required aria-label="Adresse de lecture" />
      <input placeholder="Droits d'usage (obligatoire : propriété, licence, autorisation)" value={f.rights} maxLength={500} onChange={(e) => setF({ ...f, rights: e.target.value })} required aria-label="Droits d'usage" />
      {f.kind === "live" && <label>Début prévu <input style={{ width: "auto" }} type="datetime-local" value={f.scheduledAt} onChange={(e) => setF({ ...f, scheduledAt: e.target.value })} /></label>}
      <p><button className="btn" type="submit">Enregistrer en brouillon</button></p>
    </form>
  );
}

function CampaignForm({ events, onCreate }: { events: Ev[]; onCreate: (b: object) => void }) {
  const empty = { category: "announcements", title: "", body: "", audience: "all", eventId: "", language: "fr", when: "" };
  const [f, setF] = useState(empty);
  return (
    <form className="card" onSubmit={(e) => {
      e.preventDefault();
      onCreate({ category: f.category, title: f.title, body: f.body, audience: f.audience,
        ...(f.audience === "event" ? { eventId: f.eventId } : {}), ...(f.audience === "language" ? { language: f.language } : {}),
        scheduledAt: f.when ? new Date(f.when).toISOString() : null });
      setF(empty);
    }}>
      <h2>Nouvelle notification</h2>
      <p className="muted">Texte public et court : n'écrivez jamais d'information confidentielle (prière, santé, situation personnelle).</p>
      <label>Catégorie <select style={{ width: "auto" }} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{Object.entries(NCAT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>{" "}
      <label>Public <select style={{ width: "auto" }} value={f.audience} onChange={(e) => setF({ ...f, audience: e.target.value })}><option value="all">Tous</option><option value="event">Inscrits à un événement</option><option value="language">Une langue</option></select></label>
      {f.audience === "event" && <select value={f.eventId} onChange={(e) => setF({ ...f, eventId: e.target.value })} required aria-label="Événement"><option value="">— événement —</option>{events.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}</select>}
      {f.audience === "language" && <select value={f.language} onChange={(e) => setF({ ...f, language: e.target.value })} aria-label="Langue"><option value="fr">Français</option><option value="en">English</option><option value="ht">Kreyòl</option></select>}
      <input placeholder="Titre (80 max)" value={f.title} maxLength={80} onChange={(e) => setF({ ...f, title: e.target.value })} required aria-label="Titre" />
      <textarea style={{ minHeight: 60 }} placeholder="Message (240 max)" value={f.body} maxLength={240} onChange={(e) => setF({ ...f, body: e.target.value })} required aria-label="Message" />
      <label>Programmer (facultatif) <input style={{ width: "auto" }} type="datetime-local" value={f.when} onChange={(e) => setF({ ...f, when: e.target.value })} /></label>
      <p><button className="btn" type="submit">Enregistrer</button></p>
    </form>
  );
}
