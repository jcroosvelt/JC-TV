"use client";
import { useEffect, useMemo, useRef, useState } from "react";

export type QueueTrack = { itemId: string; seq: number; title: string; airAt: string; endsAt: string; state: "playing" | "queued" | "done"; copy?: boolean; totalMs?: number; timeline?: { a: number; p: number; d: number }[] };
export type RadioState = { id: string; loopMode?: "off" | "one" | "all"; pausedAt?: string | null; now?: string; queue?: QueueTrack[] };
type Api = <T = unknown>(path: string, init?: RequestInit) => Promise<T>;

const mmss = (ms: number) => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const NEXT_LOOP = { off: "all", all: "one", one: "off" } as const;
const LOOP_LABEL = { off: "Répétition : non", all: "Répétition : toute la liste", one: "Répétition : le morceau à l'antenne" } as const;

/** Lecteur de la radio : morceau à l'antenne, barre de progression, pause / suivant / répétition / arrêt, puis la file « À suivre ». */
export function RadioPlayer({ live, api, run, refresh, onStop, busy }: { live: RadioState; api: Api; run: (fn: () => Promise<unknown>, ok: string) => Promise<void>; refresh: () => Promise<void>; onStop: () => void; busy: boolean }) {
  const [, tick] = useState(0);
  const fetchedAt = useMemo(() => Date.now(), [live]);                                 // instant de réception de cet état
  const paused = !!live.pausedAt;
  const [drag, setDrag] = useState<number | null>(null);                                  // valeur du curseur pendant qu'on le déplace (ms)
  const [asked, setAsked] = useState<{ ms: number; at: number } | null>(null);          // position demandée, affichée le temps que la radio la rejoigne
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 500); return () => clearInterval(t); }, []);
  // L'horloge de la radio est celle du serveur. En pause, des segments muets passent : la position ne bouge pas.
  const nowMs = live.now ? Date.parse(live.now) + Date.now() - fetchedAt : Date.now();
  const queue = (live.queue ?? []).filter((q) => q.state !== "done");
  const current = queue.find((q) => q.state === "playing") ?? null;
  const upcoming = queue.filter((q) => q !== current);
  const total = current?.totalMs ?? 0;
  // Position réelle : la ligne du temps du morceau (elle suit les sauts avant / arrière à l'heure où ils passent à l'antenne).
  const real = (() => {
    const tl = current?.timeline; if (!tl?.length) return 0;
    const row = [...tl].reverse().find((r) => r.a <= nowMs) ?? tl[0]!;
    return Math.min(total, Math.max(0, row.p + Math.max(0, Math.min(row.d, nowMs - row.a))));
  })();
  const askedActive = asked && Date.now() - asked.at < 20_000 && Math.abs(real - asked.ms) > 12_000 ? asked.ms : null;
  const elapsed = drag ?? askedActive ?? real;
  const loop = live.loopMode ?? "off";
  // Morceaux d'origine déplaçables : en attente, et pas sur le point de passer à l'antenne (le serveur refuse en dessous de 10 s).
  const movable = upcoming.filter((q) => !q.copy && (paused || Date.parse(q.airAt) - nowMs > 12_000)).map((q) => q.itemId);
  // Fin du morceau affiché avant le prochain rafraîchissement : on redemande l'état tout de suite (une fois).
  const asked4 = useRef("");
  useEffect(() => {
    if (current && !paused && nowMs >= Date.parse(current.endsAt) && asked4.current !== current.itemId + current.endsAt) { asked4.current = current.itemId + current.endsAt; void refresh(); }
  });
  const reorder = (from: string, to: string) => {
    const o = [...movable]; const i = o.indexOf(from), j = o.indexOf(to);
    if (i < 0 || j < 0 || i === j) return;
    o.splice(i, 1); o.splice(j, 0, from);
    void run(async () => { await api(`/api/admin/live-audio/${live.id}/reorder`, { method: "POST", body: JSON.stringify({ order: o }) }); await refresh(); }, "Ordre modifié.");
  };
  const commitSeek = (ms: number) => {
    setDrag(null); setAsked({ ms, at: Date.now() });
    void run(async () => { await api(`/api/admin/live-audio/${live.id}/seek`, { method: "POST", body: JSON.stringify({ positionMs: Math.round(ms) }) }); await refresh(); }, "Position modifiée.");
  };
  const act = (path: string, ok: string, body: unknown = {}) => run(async () => { await api(`/api/admin/live-audio/${live.id}/${path}`, { method: "POST", body: JSON.stringify(body) }); await refresh(); }, ok);

  return (
    <section className="player" aria-label="Lecteur de la radio">
      <div className="player-now">
        <span className={`eq${paused || !current ? " eq-off" : ""}`} aria-hidden="true"><i /><i /><i /><i /></span>
        <div className="player-meta">
          <span className="player-kicker">{paused ? "En pause" : current ? "À l'antenne" : "En attente du prochain morceau"}</span>
          <strong className="player-title">{current ? current.title : upcoming[0]?.title ?? "—"}{current?.copy ? " ↻" : ""}</strong>
          <span className="player-next">{upcoming[0] ? `Ensuite : ${upcoming[0].title}` : loop === "off" ? "Dernier morceau : la radio s'arrêtera ensuite." : ""}</span>
        </div>
      </div>
      <div className="player-time">
        <span>{mmss(elapsed)}</span>
        <input type="range" className="player-seek" aria-label="Position dans le morceau" aria-valuetext={`${mmss(elapsed)} sur ${mmss(total)}`}
          min={0} max={Math.max(1, Math.round(total / 1000))} step={1} value={Math.round(elapsed / 1000)} disabled={!current || total <= 0 || busy}
          style={{ ["--p" as string]: `${total ? Math.min(100, (elapsed / total) * 100) : 0}%` }}
          onChange={(e) => setDrag(Number(e.target.value) * 1000)}
          onPointerUp={(e) => commitSeek(Number((e.target as HTMLInputElement).value) * 1000)}
          onKeyUp={(e) => { if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"].includes(e.key)) commitSeek(Number((e.target as HTMLInputElement).value) * 1000); }} />
        <span>{current ? `-${mmss(total - elapsed)}` : "0:00"}</span>
      </div>
      <div className="player-controls" role="group" aria-label="Commandes">
        <button type="button" className={`pbtn${loop !== "off" ? " pbtn-on" : ""}`} aria-label={`${LOOP_LABEL[loop]} (cliquer pour changer)`} title={LOOP_LABEL[loop]}
          onClick={() => void act("loop", "Répétition modifiée.", { mode: NEXT_LOOP[loop] })}>
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z" fill="currentColor" /></svg>
          {loop === "one" && <b className="pbtn-badge">1</b>}
        </button>
        <button type="button" className="pbtn pbtn-main" aria-label={paused ? "Reprendre la radio" : "Mettre la radio en pause"} title={paused ? "Reprendre" : "Pause"}
          onClick={() => void act(paused ? "resume" : "pause", paused ? "Radio reprise." : "Radio en pause.")}>
          {paused
            ? <svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor" /></svg>
            : <svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><path d="M6 5h4v14H6zm8 0h4v14h-4z" fill="currentColor" /></svg>}
        </button>
        <button type="button" className="pbtn" aria-label="Passer au morceau suivant" title="Morceau suivant" onClick={() => void act("skip", "Passage au morceau suivant.")}>
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M6 6l9 6-9 6V6zm10 0h2v12h-2z" fill="currentColor" /></svg>
        </button>
        <button type="button" className="pbtn pbtn-stop" aria-label="Arrêter la radio et tout effacer" title="Arrêter et tout effacer" onClick={onStop}>
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 6h12v12H6z" fill="currentColor" /></svg>
        </button>
      </div>
      {loop !== "off" && <p className="player-note">{LOOP_LABEL[loop]}. La radio ne s&apos;arrête pas toute seule et garde les morceaux envoyés en mémoire jusqu&apos;à l&apos;arrêt. Retirer un morceau d&apos;origine retire aussi ses répétitions.</p>}
      {paused && <p className="player-note">Les auditeurs finissent ce qu&apos;ils ont en réserve (quelques secondes), puis entendent du silence jusqu&apos;à la reprise. Après 30 minutes de pause, la radio s&apos;arrête.</p>}
      {upcoming.length > 0 && (
        <ol className="player-list" aria-label="À suivre">
          {upcoming.map((q) => {
            const mv = movable.indexOf(q.itemId);
            return (
              <li key={q.itemId} draggable={mv >= 0 && !busy} className={`${dragId === q.itemId ? "dragging" : ""}${overId === q.itemId && dragId !== q.itemId ? " drop-target" : ""}`}
                onDragStart={(e) => { if (mv < 0) return; setDragId(q.itemId); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", q.itemId); }}
                onDragOver={(e) => { if (dragId !== null && mv >= 0) { e.preventDefault(); setOverId(q.itemId); } }}
                onDragLeave={() => setOverId((o) => (o === q.itemId ? null : o))}
                onDrop={(e) => { e.preventDefault(); const from = dragId; setDragId(null); setOverId(null); if (from !== null && mv >= 0) reorder(from, q.itemId); }}
                onDragEnd={() => { setDragId(null); setOverId(null); }}>
                {mv >= 0 ? <span className="player-grip" aria-hidden="true" title="Glisser pour changer l'ordre">⠿</span> : <span className="player-grip-off" aria-hidden="true" />}
                <span className="player-li-title">{q.title}{q.copy ? " ↻" : ""}</span>
                <span className="muted">{mmss(Date.parse(q.endsAt) - Date.parse(q.airAt))} · vers {new Date(q.airAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</span>
                {mv >= 0 && (
                  <span className="player-move" role="group" aria-label={`Déplacer ${q.title}`}>
                    <button type="button" className="btn btn-ghost btn-sm" aria-label={`Monter ${q.title}`} disabled={mv === 0 || busy} onClick={() => reorder(q.itemId, movable[mv - 1]!)}>↑</button>
                    <button type="button" className="btn btn-ghost btn-sm" aria-label={`Descendre ${q.title}`} disabled={mv === movable.length - 1 || busy} onClick={() => reorder(q.itemId, movable[mv + 1]!)}>↓</button>
                  </span>
                )}
                <button type="button" className="btn btn-ghost btn-sm" aria-label={`Retirer ${q.title} de la file`} onClick={() => void run(async () => { await api(`/api/admin/live-audio/${live.id}/track?item=${q.itemId}`, { method: "DELETE" }); await refresh(); }, "Morceau retiré de la file.")}>Retirer</button>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
