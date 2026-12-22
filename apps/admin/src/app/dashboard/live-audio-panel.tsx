"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { splitMp3 } from "@/lib/mp3-frames";

type QueueTrack = { seq: number; title: string; airAt: string; endsAt: string; state: "playing" | "queued" | "done"; copy?: boolean };
type LoopMode = "off" | "one" | "all";
type Live = { id: string; mediaId: string; mode: "live" | "playlist"; startedAt: string; lastSeq: number | null; endMs: number; lastSegmentAt: string | null; loopMode?: LoopMode; queue?: QueueTrack[] } | null;
type Api = <T = unknown>(path: string, init?: RequestInit) => Promise<T>;
type Job = { seq: number; ms: number; body: Blob };

const SEGMENT_SECONDS = 6;
const MIN_LAST_SEGMENT_SECONDS = 1;
const KBPS = 64;
const RATE = 48000;   // 1152 échantillons par trame MP3 = 24 ms exactement : les morceaux ont une durée entière en ms

/** Longueur d'une trame MP3 (MPEG-1 couche III) d'après son en-tête ; 0 si ce n'est pas un en-tête valide. */
function frameLength(b: Uint8Array, o: number): number {
  if (o + 4 > b.length || b[o] !== 0xff || (b[o + 1]! & 0xe0) !== 0xe0) return 0;
  const br = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320][(b[o + 2]! >> 4) & 15] ?? 0;
  const sr = [44100, 48000, 32000][(b[o + 2]! >> 2) & 3] ?? 0;
  return br && sr ? Math.floor((144 * br * 1000) / sr) + ((b[o + 2]! >> 1) & 1) : 0;
}

const fmt = (s: number) => `${String(Math.floor(s / 3600)).padStart(2, "0")}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

/**
 * Diffusion audio en direct depuis le navigateur : micro → MP3 (segments de ~6 s) → serveur → radio de l'application.
 * Aucun service externe. Il faut garder cet onglet ouvert pendant toute la diffusion.
 */
export function LiveAudioPanel({ api, run }: { api: Api; run: (fn: () => Promise<unknown>, ok: string) => Promise<void> }) {
  const [live, setLive] = useState<Live>(null);
  const [capturing, setCapturing] = useState(false);
  const [title, setTitle] = useState("Messe en direct");
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceId, setDeviceId] = useState("");
  const [muted, setMuted] = useState(false);
  const [source, setSource] = useState<"mic" | "files">("mic");
  const [files, setFiles] = useState<File[]>([]);
  const [now, setNow] = useState("");
  const [upload, setUpload] = useState<{ done: number; total: number; name: string } | null>(null);
  const cancelUpload = useRef(false);
  const [level, setLevel] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [sent, setSent] = useState(0);
  const [pending, setPending] = useState(0);
  const [problem, setProblem] = useState("");
  const mutedRef = useRef(false);
  const st = useRef<{ ctx: AudioContext; stream: MediaStream | null; node: AudioWorkletNode; stopped: boolean; id: string } | null>(null);

  const refresh = useCallback(async () => { setLive(await api<Live>("/api/admin/live-audio")); }, [api]);
  useEffect(() => { void refresh(); }, [refresh]);
  const queueLive = live?.mode === "playlist";
  useEffect(() => {                                       // la file avance toute seule : on rafraîchit l'état de temps en temps
    if (!queueLive) return;
    const t = setInterval(() => void refresh(), 10_000);
    return () => clearInterval(t);
  }, [queueLive, refresh]);
  useEffect(() => { mutedRef.current = muted; }, [muted]);
  useEffect(() => {
    if (!capturing) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    const t = setInterval(() => setElapsed((x) => x + 1), 1000);
    return () => { window.removeEventListener("beforeunload", warn); clearInterval(t); };
  }, [capturing]);
  const listDevices = useCallback(async () => {
    try { setDevices((await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "audioinput")); } catch { /* sans micro */ }
  }, []);
  useEffect(() => { if (typeof navigator !== "undefined" && navigator.mediaDevices) void listDevices(); }, [listDevices]);

  /**
   * Radio : les MP3 sont découpés aux limites de trames dans le navigateur et envoyés d'avance (bien plus vite que leur durée).
   * Le serveur les met à la suite dans la file d'attente et les fait passer à l'antenne en temps réel, l'un après l'autre.
   * On peut en ajouter à tout moment ; quand la file est vide, la radio s'arrête et tout est effacé.
   * Renvoie false si un fichier n'est pas un MP3 exploitable (on retombe alors sur l'encodage en direct).
   */
  async function startPlaylist(): Promise<boolean> {
    // État frais : avec la répétition, le serveur ajoute des copies à la file, le numéro du prochain segment change tout seul.
    const fresh = await api<Live>("/api/admin/live-audio").catch(() => live);
    const queued = fresh?.mode === "playlist" ? fresh : null;
    const split = [];
    for (const f of files) {
      if (f.size > 40_000_000) { setProblem(`« ${f.name} » dépasse 40 Mo.`); return true; }
      const sp = splitMp3(new Uint8Array(await f.arrayBuffer()));
      if (!sp) { setProblem(`« ${f.name} » n'est pas un MP3 standard (MPEG-1 couche 3).${queued ? "" : " Diffusion en direct classique utilisée à la place."}`); return !!queued; }
      split.push({ name: f.name, sp });
    }
    const total = split.reduce((a, x) => a + x.sp.segments.length, 0);
    const bytes = split.reduce((a, x) => a + x.sp.segments.reduce((b, g) => b + g.bytes.length, 0), 0);
    if (bytes > 60_000_000) { setProblem("Trop lourd (60 Mo maximum à la fois dans la file)."); return true; }
    let id = queued?.id ?? "";
    if (!id) {
      try { id = (await api<{ id: string }>("/api/admin/live-audio", { method: "POST", body: JSON.stringify({ title, mode: "playlist" }) })).id; }
      catch (e) { setProblem(e instanceof Error ? e.message : "Démarrage impossible."); return true; }
    }
    cancelUpload.current = false;
    let seq = queued ? (queued.lastSeq ?? -1) + 1 : 0, cum = queued?.endMs ?? 0, done = 0, trackFirst = -1;
    setUpload({ done: 0, total, name: split[0]?.name ?? "" });
    try {
      for (const t of split) for (const [i, g] of t.sp.segments.entries()) {
        if (cancelUpload.current) throw new Error("annulé");
        if (i === 0) trackFirst = seq;
        const before = cum; cum += (g.samples * 1000) / t.sp.sampleRate;
        const ms = Math.round(cum) - Math.round(before);                      // cumul arrondi : aucune dérive entre les morceaux
        const name = encodeURIComponent(t.name.replace(/\.[^.]+$/, "").slice(0, 200));
        let ok = false;
        for (let a = 0; a < 6 && !ok; a++) {
          try {
            const r = await fetch(`/api/admin/live-audio/${id}/segment?seq=${seq}&ms=${ms}${i === 0 ? `&disc=1&title=${name}` : ""}`, { method: "POST", headers: { "content-type": "audio/mpeg" }, body: g.bytes as BodyInit });
            if (r.ok) ok = true;
            else if (r.status >= 400 && r.status < 500 && r.status !== 429) throw new Error((await r.json().catch(() => null))?.error ?? "Refusé par le serveur.");
            else throw new Error("temporaire");
          } catch (e) { if (e instanceof Error && e.message !== "temporaire" && !(e instanceof TypeError)) throw e; await new Promise((res) => setTimeout(res, 700 * 2 ** a)); }
        }
        if (!ok) throw new Error("Connexion perdue pendant l'envoi.");
        seq++; done++; setUpload({ done, total, name: t.name });
      }
    } catch (e) {
      // Un morceau envoyé à moitié ne doit pas passer à l'antenne : on le retire (ou on arrête la radio si elle vient d'être créée et est vide).
      if (!queued && trackFirst <= 0) await api(`/api/admin/live-audio/${id}/stop`, { method: "POST", body: "{}" }).catch(() => undefined);
      else if (trackFirst >= 0) await api(`/api/admin/live-audio/${id}/track?seq=${trackFirst}`, { method: "DELETE" }).catch(() => undefined);
      if (!(e instanceof Error && e.message === "annulé")) setProblem(e instanceof Error ? e.message : "Envoi impossible.");
    }
    setFiles([]); setUpload(null); await refresh();
    return true;
  }

  async function start() {
    setProblem("");
    if (source === "files" && files.length) { if (await startPlaylist()) return; }
    if (live) { setProblem("Une diffusion est déjà en cours."); return; }
    if (source === "mic" && !navigator.mediaDevices?.getUserMedia) { setProblem("Ce navigateur ne permet pas d'utiliser le micro (HTTPS requis)."); return; }
    let stream: MediaStream | null = null;
    if (source === "files" && files.length === 0) { setProblem("Choisissez au moins un fichier audio."); return; }
    if (source === "mic") try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: deviceId ? { exact: deviceId } : undefined, channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    } catch { setProblem("Accès au micro refusé. Autorisez le micro pour ce site dans le navigateur, puis recommencez."); return; }
    if (source === "mic") await listDevices();
    let id = "";
    try { id = (await api<{ id: string }>("/api/admin/live-audio", { method: "POST", body: JSON.stringify({ title }) })).id; }
    catch (e) { stream?.getTracks().forEach((t) => t.stop()); setProblem(e instanceof Error ? e.message : "Démarrage impossible."); return; }

    const { Mp3Encoder } = await import("@breezystack/lamejs");
    const ctx = new AudioContext({ sampleRate: RATE });
    const rate = ctx.sampleRate;
    const objectUrls: string[] = [];
    const player = new Audio();
    let src: AudioNode;
    if (stream) src = ctx.createMediaStreamSource(stream);
    else { player.crossOrigin = "anonymous"; src = ctx.createMediaElementSource(player); }
    try { await ctx.audioWorklet.addModule("/live-audio-worklet.js"); }
    catch { stream?.getTracks().forEach((t) => t.stop()); await ctx.close().catch(() => undefined); await api(`/api/admin/live-audio/${id}/stop`, { method: "POST", body: "{}" }).catch(() => undefined); setProblem("Ce navigateur ne sait pas capter le son en direct (mettez Chrome à jour)."); return; }
    const node = new AudioWorkletNode(ctx, "live-tap", { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: "explicit" });
    const sink = ctx.createGain(); sink.gain.value = stream ? 0 : 1;   // micro : jamais renvoyé dans les haut-parleurs (écho) ; fichiers : audibles ici, ce qui empêche le navigateur de suspendre la page en arrière-plan
    src.connect(node); node.connect(sink); sink.connect(ctx.destination);
    const state = { ctx, stream, node, stopped: false, id };
    st.current = state;
    if (!stream) {
      // Musique : les fichiers sont lus l'un après l'autre (à vitesse normale) et envoyés comme le micro. Vous ne les entendez pas ici.
      let k = 0;
      const next = () => {
        if (state.stopped) return;
        if (k >= files.length) { setNow("Liste terminée"); setTimeout(() => { if (!state.stopped) void stopRef.current(); }, 4000); return; }
        const f = files[k++]!; setNow(f.name);
        const u = URL.createObjectURL(f); objectUrls.push(u); player.src = u;
        player.play().catch(() => { setProblem(`Impossible de lire « ${f.name} ».`); next(); });
      };
      player.onended = next; player.onerror = () => { setProblem(`Fichier illisible : ${files[k - 1]?.name ?? ""}`); next(); };
      void ctx.resume().then(next);
    }

    let wake: WakeLockSentinel | null = null;               // garde l'écran allumé (un téléphone qui s'endort coupe le son)
    try { wake = (await navigator.wakeLock?.request("screen")) ?? null; } catch { /* non supporté : sans conséquence */ }
    const queue: Job[] = []; let seq = 0, uploading = false, failed = false;
    // Un SEUL encodeur pour toute la diffusion (pas de coupure ni de blanc entre les morceaux) ; on découpe le flux MP3 aux limites de trames.
    const enc = new Mp3Encoder(1, rate, KBPS);
    let pendingBytes = new Uint8Array(0);
    const framesPerSegment = Math.ceil((SEGMENT_SECONDS * rate) / 1152);
    const takeFrames = (max: number, force: boolean) => {
      let o = 0, n = 0;
      while (n < max) { const l = frameLength(pendingBytes, o); if (!l || o + l > pendingBytes.length) break; o += l; n++; }
      if (n === 0 || (!force && n < max)) return;
      if (force && (n * 1152) / rate < MIN_LAST_SEGMENT_SECONDS) { pendingBytes = new Uint8Array(0); return; }
      const body = pendingBytes.slice(0, o); pendingBytes = pendingBytes.slice(o);
      queue.push({ seq: seq++, ms: Math.round((n * 1152 * 1000) / rate), body: new Blob([body as BlobPart], { type: "audio/mpeg" }) });
      setPending(queue.length); void pump();
    };
    const feed = (pcm: Int16Array) => {
      for (let o = 0; o < pcm.length; o += 1152) {
        const b = enc.encodeBuffer(pcm.subarray(o, o + 1152));
        if (b.length) { const m = new Uint8Array(pendingBytes.length + b.length); m.set(pendingBytes); m.set(b, pendingBytes.length); pendingBytes = m; }
      }
      while (true) { const before = pendingBytes.length; takeFrames(framesPerSegment, false); if (pendingBytes.length === before) break; }
    };
    const pump = async () => {
      if (uploading) return; uploading = true;
      while (queue.length && !failed) {
        const j = queue[0]!;
        let ok = false;
        for (let attempt = 0; attempt < 8 && !ok; attempt++) {
          try {
            const r = await fetch(`/api/admin/live-audio/${id}/segment?seq=${j.seq}&ms=${j.ms}`, { method: "POST", headers: { "content-type": "audio/mpeg" }, body: j.body });
            if (r.ok) ok = true;
            else if (r.status === 400 || r.status === 403 || r.status === 404 || r.status === 409) { failed = true; setProblem("Le serveur a refusé le son (la diffusion a peut-être été arrêtée ailleurs)."); break; }
            else throw new Error(String(r.status));
          } catch { await new Promise((res) => setTimeout(res, Math.min(8000, 700 * 2 ** attempt))); }
        }
        if (!ok && !failed) { failed = true; setProblem("Connexion perdue : le son n'arrive plus aux auditeurs. Vérifiez internet puis arrêtez et relancez la diffusion."); }
        queue.shift(); if (ok) setSent((x) => x + 1);
        setPending(queue.length);
      }
      uploading = false;
    };
    node.port.onmessage = (e: MessageEvent<Float32Array>) => {
      if (state.stopped) return;
      const inp = e.data;
      const out = new Int16Array(inp.length);
      let peak = 0;
      for (let i = 0; i < inp.length; i++) {
        const v = mutedRef.current ? 0 : Math.max(-1, Math.min(1, inp[i]!));
        peak = Math.max(peak, Math.abs(v));
        out[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
      }
      setLevel(peak);
      feed(out);
    };
    (state as typeof state & { finish?: () => Promise<void> }).finish = async () => {
      state.stopped = true; void wake?.release().catch(() => undefined); player.pause(); node.disconnect(); src.disconnect(); stream?.getTracks().forEach((t) => t.stop()); objectUrls.forEach((u) => URL.revokeObjectURL(u));
      const tail = enc.flush();
      if (tail.length) { const m = new Uint8Array(pendingBytes.length + tail.length); m.set(pendingBytes); m.set(tail, pendingBytes.length); pendingBytes = m; }
      takeFrames(framesPerSegment, true);
      for (let i = 0; i < 600 && (queue.length || uploading) && !failed; i++) await new Promise((res) => setTimeout(res, 300));
      await ctx.close().catch(() => undefined);
    };
    setNow(""); setElapsed(0); setSent(0); setPending(0); setMuted(false); setCapturing(true); await refresh();
  }

  const stopRef = useRef<() => Promise<void>>(async () => undefined);
  async function stop() {
    const s = st.current as (typeof st.current & { finish?: () => Promise<void> }) | null;
    await run(async () => {
      if (s?.finish) await s.finish();
      const id = s?.id ?? live?.id;
      if (id) await api(`/api/admin/live-audio/${id}/stop`, { method: "POST", body: "{}" });
      st.current = null; setCapturing(false); setLevel(0); await refresh();
    }, "Diffusion terminée.");
  }

  stopRef.current = stop;
  return (
    <section className="card" aria-labelledby="live-audio-title">
      <h2 id="live-audio-title">Radio : micro et file de morceaux</h2>
      {upload && (
        <>
          <p><strong>Envoi en cours</strong> — {upload.name} · {upload.done}/{upload.total}</p>
          <progress max={upload.total} value={upload.done} style={{ width: "100%" }} />
          <div className="actions"><button className="btn btn-ghost" onClick={() => { cancelUpload.current = true; }}>Annuler</button></div>
        </>
      )}
      {!capturing && !live && !upload && (
        <>
          <p className="muted">Votre micro est envoyé directement à la radio de l&apos;application, sans service externe. Gardez cet onglet ouvert pendant toute la diffusion. Délai d&apos;écoute : environ 15 à 25 secondes.</p>
          <label>Titre de la diffusion<input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} /></label>
          <label>Source du son
            <select value={source} onChange={(e) => setSource(e.target.value as "mic" | "files")}>
              <option value="mic">Micro (voix, messe, instruments)</option>
              <option value="files">Fichiers audio (musique, MP3…)</option>
            </select>
          </label>
          {source === "files" && (
            <label>Morceaux MP3 (mis en file, lus l&apos;un après l&apos;autre)
              <input type="file" accept="audio/*" multiple onChange={(e) => { const all = Array.from(e.target.files ?? []); setFiles(all.slice(0, 10)); setProblem(all.length > 10 ? "Dix morceaux au maximum : les 10 premiers ont été gardés." : ""); }} />
            </label>
          )}
          {source === "files" && files.length > 0 && (
            <ol aria-label="Ordre de lecture">
              {files.map((f, i) => (
                <li key={`${f.name}-${i}`}>
                  {f.name} <span className="muted">({(f.size / 1_000_000).toFixed(1)} Mo)</span>{" "}
                  <button type="button" className="btn btn-ghost btn-sm" disabled={i === 0} aria-label={`Monter ${f.name}`} onClick={() => setFiles((l) => { const c = [...l]; [c[i - 1], c[i]] = [c[i]!, c[i - 1]!]; return c; })}>▲</button>
                  <button type="button" className="btn btn-ghost btn-sm" disabled={i === files.length - 1} aria-label={`Descendre ${f.name}`} onClick={() => setFiles((l) => { const c = [...l]; [c[i + 1], c[i]] = [c[i]!, c[i + 1]!]; return c; })}>▼</button>
                  <button type="button" className="btn btn-ghost btn-sm" aria-label={`Retirer ${f.name}`} onClick={() => setFiles((l) => l.filter((_, k) => k !== i))}>✕</button>
                </li>
              ))}
            </ol>
          )}
          {source === "files" && <p className="muted">Comme une vraie radio : les morceaux passent à la suite, en temps réel, et les fidèles qui ouvrent la radio entendent ce qui passe à ce moment. Vous pouvez en ajouter d&apos;autres à tout moment, pendant la lecture : ils jouent dès que le précédent est terminé. Quand il n&apos;y a plus rien, la radio s&apos;arrête et chaque morceau joué est effacé du serveur. Vous pouvez fermer cette page une fois les fichiers envoyés. MP3 conseillé (60 Mo maximum à la fois) ; un autre format passe par la diffusion en direct classique. Ne diffusez que ce dont l&apos;église a les droits.</p>}
          {source === "mic" && <label>Micro
            <select value={deviceId} onChange={(e) => setDeviceId(e.target.value)}>
              <option value="">Micro par défaut</option>
              {devices.map((d, i) => <option key={d.deviceId || i} value={d.deviceId}>{d.label || `Micro ${i + 1}`}</option>)}
            </select>
          </label>}
          <div className="actions"><button className="btn" disabled={!title.trim()} onClick={() => void start()}>{source === "files" ? "Mettre en ligne la radio" : "Démarrer la diffusion"}</button></div>
        </>
      )}
      {capturing && (
        <>
          <p><strong>EN DIRECT</strong> — {fmt(elapsed)} · {sent} segment(s) envoyé(s){pending > 1 ? ` · ${pending} en attente` : ""}{now ? ` · ${now}` : ""}</p>
          <div role="meter" aria-label="Niveau du micro" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)} style={{ height: 12, background: "#e5e7eb", borderRadius: 6, overflow: "hidden" }}>
            <div style={{ width: `${Math.min(100, Math.round(level * 100))}%`, height: "100%", background: level > 0.95 ? "#dc2626" : "#16a34a", transition: "width .1s" }} />
          </div>
          {!muted && level < 0.01 && elapsed > 5 && !now && <p className="muted">Aucun son détecté : vérifiez le micro choisi et le volume.</p>}
          <div className="actions">
            <button className="btn btn-ghost" onClick={() => setMuted((m) => !m)}>{muted ? "Réactiver le micro" : "Couper le micro (silence)"}</button>
            <button className="btn btn-danger" onClick={() => void stop()}>Terminer la diffusion</button>
          </div>
        </>
      )}
      {!capturing && live?.mode === "playlist" && (
        <>
          <p className="alert" role="status"><strong>La radio est à l&apos;antenne.</strong> Les morceaux passent l&apos;un après l&apos;autre, en temps réel, même si vous fermez cette page. Quand il n&apos;y a plus rien à jouer, la radio s&apos;arrête seule et tout est effacé.</p>
          <div className="actions" role="group" aria-label="Lecteur">
            <label>Répéter{" "}
              <select value={live.loopMode ?? "off"} onChange={(e) => void run(async () => { await api(`/api/admin/live-audio/${live.id}/loop`, { method: "POST", body: JSON.stringify({ mode: e.target.value }) }); await refresh(); }, "Répétition modifiée.")}>
                <option value="off">Non</option>
                <option value="one">Le morceau à l&apos;antenne</option>
                <option value="all">Toute la liste</option>
              </select>
            </label>
            <button type="button" className="btn btn-ghost" onClick={() => void run(async () => { await api(`/api/admin/live-audio/${live.id}/skip`, { method: "POST", body: "{}" }); await refresh(); }, "Passage au morceau suivant.")}>Passer au morceau suivant ⏭</button>
          </div>
          {live.loopMode && live.loopMode !== "off" && <p className="muted">Répétition active : la radio ne s&apos;arrête pas toute seule et garde les morceaux envoyés en mémoire. Choisissez « Non » ou arrêtez la radio pour tout effacer. Pour retirer un morceau de la boucle, arrêtez la radio et recommencez.</p>}
          <ol aria-label="File d'attente de la radio">
            {(live.queue ?? []).filter((q) => q.state !== "done").map((q) => (
              <li key={q.seq}>
                <strong>{q.title}</strong>{q.copy ? " ↻" : ""}{" "}
                <span className="muted">
                  {q.state === "playing" ? `à l'antenne, jusqu'à ${new Date(q.endsAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}` : `en attente, vers ${new Date(q.airAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`}
                </span>{" "}
                {q.state === "queued" && <button type="button" className="btn btn-ghost btn-sm" aria-label={`Retirer ${q.title} de la file`} onClick={() => void run(async () => { await api(`/api/admin/live-audio/${live.id}/track?seq=${q.seq}`, { method: "DELETE" }); await refresh(); }, "Morceau retiré de la file.")}>Retirer</button>}
              </li>
            ))}
          </ol>
          {!upload && (
            <>
              <label>Ajouter à la file (MP3, 10 morceaux au plus en attente)
                <input type="file" accept="audio/*" multiple onChange={(e) => { const all = Array.from(e.target.files ?? []); setFiles(all.slice(0, 10)); setProblem(all.length > 10 ? "Dix morceaux au maximum à la fois." : ""); }} />
              </label>
              <div className="actions">
                <button className="btn" disabled={!files.length} onClick={() => void startPlaylist()}>Ajouter à la file</button>
                <button className="btn btn-danger" onClick={() => void stop()}>Arrêter la radio et tout effacer</button>
              </div>
            </>
          )}
        </>
      )}
      {!capturing && !upload && live && live.mode !== "playlist" && (
        <>
          <p className="alert" role="status">Une diffusion est marquée « en cours » mais ce navigateur n&apos;envoie plus de son (onglet fermé ?). Elle se clôture seule après 2 minutes sans son, ou vous pouvez la terminer maintenant.</p>
          <div className="actions"><button className="btn btn-danger" onClick={() => void stop()}>Terminer la diffusion</button></div>
        </>
      )}
      {problem && <p className="alert" role="alert">{problem}</p>}
    </section>
  );
}
