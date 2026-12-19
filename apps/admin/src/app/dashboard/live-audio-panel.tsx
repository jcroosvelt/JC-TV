"use client";
import { useCallback, useEffect, useRef, useState } from "react";

type Live = { id: string; mediaId: string; startedAt: string; lastSeq: number | null; lastSegmentAt: string | null } | null;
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
  const [level, setLevel] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [sent, setSent] = useState(0);
  const [pending, setPending] = useState(0);
  const [problem, setProblem] = useState("");
  const mutedRef = useRef(false);
  const st = useRef<{ ctx: AudioContext; stream: MediaStream | null; node: AudioWorkletNode; stopped: boolean; id: string } | null>(null);

  const refresh = useCallback(async () => { setLive(await api<Live>("/api/admin/live-audio")); }, [api]);
  useEffect(() => { void refresh(); }, [refresh]);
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

  async function start() {
    setProblem("");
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
      <h2 id="live-audio-title">Diffuser du son en direct</h2>
      {!capturing && !live && (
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
            <label>Fichiers audio (lus l&apos;un après l&apos;autre)
              <input type="file" accept="audio/*" multiple onChange={(e) => setFiles(Array.from(e.target.files ?? []))} />
              {files.length > 0 && <span className="muted">{files.length} fichier(s) : {files.map((f) => f.name).join(", ")}</span>}
            </label>
          )}
          {source === "files" && <p className="muted">Vous entendez la musique sur cet appareil pendant la diffusion : c&apos;est voulu, sinon le navigateur peut couper le son quand vous quittez la page (baissez le volume si besoin). Ne diffusez que de la musique dont l&apos;église a les droits (œuvres libres, compositions de la chorale, licence). La diffusion s&apos;arrête à la fin de la liste.</p>}
          {source === "mic" && <label>Micro
            <select value={deviceId} onChange={(e) => setDeviceId(e.target.value)}>
              <option value="">Micro par défaut</option>
              {devices.map((d, i) => <option key={d.deviceId || i} value={d.deviceId}>{d.label || `Micro ${i + 1}`}</option>)}
            </select>
          </label>}
          <div className="actions"><button className="btn" disabled={!title.trim()} onClick={() => void start()}>Démarrer la diffusion</button></div>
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
      {!capturing && live && (
        <>
          <p className="alert" role="status">Une diffusion est marquée « en cours » mais ce navigateur n&apos;envoie plus de son (onglet fermé ?). Elle se clôture seule après 2 minutes sans son, ou vous pouvez la terminer maintenant.</p>
          <div className="actions"><button className="btn btn-danger" onClick={() => void stop()}>Terminer la diffusion</button></div>
        </>
      )}
      {problem && <p className="alert" role="alert">{problem}</p>}
    </section>
  );
}
