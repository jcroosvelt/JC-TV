"use client";
import { useEffect, useState } from "react";

export type QueueTrack = { seq: number; title: string; airAt: string; endsAt: string; state: "playing" | "queued" | "done"; copy?: boolean };
export type RadioState = { id: string; loopMode?: "off" | "one" | "all"; pausedAt?: string | null; now?: string; queue?: QueueTrack[] };
type Api = <T = unknown>(path: string, init?: RequestInit) => Promise<T>;

const mmss = (ms: number) => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const NEXT_LOOP = { off: "all", all: "one", one: "off" } as const;
const LOOP_LABEL = { off: "Répétition : non", all: "Répétition : toute la liste", one: "Répétition : le morceau à l'antenne" } as const;

/** Lecteur de la radio : morceau à l'antenne, barre de progression, pause / suivant / répétition / arrêt, puis la file « À suivre ». */
export function RadioPlayer({ live, api, run, refresh, onStop }: { live: RadioState; api: Api; run: (fn: () => Promise<unknown>, ok: string) => Promise<void>; refresh: () => Promise<void>; onStop: () => void }) {
  const [, tick] = useState(0);
  const [fetchedAt, setFetchedAt] = useState(() => Date.now());
  useEffect(() => { setFetchedAt(Date.now()); }, [live]);
  const paused = !!live.pausedAt;
  useEffect(() => { if (paused) return; const t = setInterval(() => tick((x) => x + 1), 500); return () => clearInterval(t); }, [paused]);
  // L'horloge de la radio est celle du serveur ; en pause elle est figée.
  const nowMs = live.now ? Date.parse(live.now) + (paused ? 0 : Date.now() - fetchedAt) : Date.now();
  const queue = (live.queue ?? []).filter((q) => q.state !== "done");
  const current = queue.find((q) => q.state === "playing") ?? null;
  const upcoming = queue.filter((q) => q !== current);
  const total = current ? Date.parse(current.endsAt) - Date.parse(current.airAt) : 0;
  const elapsed = current ? Math.min(total, Math.max(0, nowMs - Date.parse(current.airAt))) : 0;
  const loop = live.loopMode ?? "off";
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
        <div className="player-bar" role="progressbar" aria-label="Progression du morceau" aria-valuemin={0} aria-valuemax={Math.max(1, Math.round(total / 1000))} aria-valuenow={Math.round(elapsed / 1000)}>
          <div style={{ width: total ? `${Math.min(100, (elapsed / total) * 100)}%` : "0%" }} />
        </div>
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
      {loop !== "off" && <p className="player-note">{LOOP_LABEL[loop]}. La radio ne s&apos;arrête pas toute seule et garde les morceaux envoyés en mémoire jusqu&apos;à l&apos;arrêt. Pour en retirer un de la boucle, arrêtez la radio et recommencez.</p>}
      {paused && <p className="player-note">Les auditeurs finissent ce qu&apos;ils ont en réserve (quelques secondes), puis attendent la reprise.</p>}
      {upcoming.length > 0 && (
        <ol className="player-list" aria-label="À suivre">
          {upcoming.map((q) => (
            <li key={q.seq}>
              <span className="player-li-title">{q.title}{q.copy ? " ↻" : ""}</span>
              <span className="muted">{mmss(Date.parse(q.endsAt) - Date.parse(q.airAt))} · vers {new Date(q.airAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</span>
              <button type="button" className="btn btn-ghost btn-sm" aria-label={`Retirer ${q.title} de la file`} onClick={() => void run(async () => { await api(`/api/admin/live-audio/${live.id}/track?seq=${q.seq}`, { method: "DELETE" }); await refresh(); }, "Morceau retiré de la file.")}>Retirer</button>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
