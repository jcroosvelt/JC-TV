/**
 * Architecture du Lot 9B (vidéo) — INTERFACE seulement, aucun fournisseur réel n'est branché par défaut.
 * Deux usages, un même fournisseur :
 *   1. Téléversement : l'administrateur envoie un fichier vidéo depuis le tableau de bord ; il est transcodé et diffusé en HLS (replay / « diffusion » d'une vidéo préenregistrée).
 *   2. Direct : le téléphone (application Android), OBS ou une régie émettent en RTMPS ; les fidèles regardent en HLS.
 * Principe de sécurité : le fichier vidéo ne passe JAMAIS par Vercel (limite de taille de corps de requête) ; le navigateur l'envoie directement
 * au fournisseur avec une adresse à usage unique créée côté serveur. Aucune clé de fournisseur n'est jamais renvoyée au navigateur ni à l'app.
 * Voir docs/VIDEO.md et ADR-019.
 */
export type AssetState = "processing" | "ready" | "error";
export interface VideoAsset { uid: string; state: AssetState; hlsUrl: string | null; thumbnailUrl: string | null; durationSec: number | null }
export interface DirectUpload { uid: string; uploadUrl: string; expiresAt: Date }
/** Entrée de direct. RTMPS : OBS et la plupart des régies/encodeurs. SRT : régies récentes (ATEM Mini Pro, vMix, encodeurs matériels). WHIP : navigateur. */
export interface LiveInput { uid: string; rtmpsUrl: string; streamKey: string; hlsUrl: string; srtUrl?: string; srtStreamId?: string; srtPassphrase?: string }

export interface VideoProvider {
  readonly name: string;
  /** Crée une adresse d'envoi à usage unique (le navigateur y envoie le fichier directement). */
  createDirectUpload(opts: { maxDurationSec: number; title: string }): Promise<DirectUpload>;
  getAsset(uid: string): Promise<VideoAsset>;
  deleteAsset(uid: string): Promise<void>;
  /** Entrée de direct : l'église y envoie sa caméra. La clé d'émission est un secret : réservée à `media.write`, jamais journalisée. */
  createLiveInput(opts: { title: string }): Promise<LiveInput>;
  /** Relit une entrée existante (adresse et clé d'émission) : la clé n'est jamais conservée chez nous. */
  getLiveInput(uid: string): Promise<LiveInput>;
  deleteLiveInput(uid: string): Promise<void>;
  /** Supprime les enregistrements des directs de cette église antérieurs à la date donnée ; renvoie leur nombre. */
  purgeRecordings(before: Date): Promise<number>;
}

export class VideoProviderError extends Error {
  constructor(public code: "not_configured" | "provider_error" | "not_found", message: string) { super(message); }
}

/** Fournisseur absent : tout appel échoue clairement (la fonction reste désactivée tant que le compte n'est pas configuré). */
export const noVideoProvider: VideoProvider = {
  name: "none",
  async createDirectUpload() { throw new VideoProviderError("not_configured", "Diffusion vidéo non configurée pour cette église."); },
  async getAsset() { throw new VideoProviderError("not_configured", "Diffusion vidéo non configurée pour cette église."); },
  async deleteAsset() { throw new VideoProviderError("not_configured", "Diffusion vidéo non configurée pour cette église."); },
  async createLiveInput() { throw new VideoProviderError("not_configured", "Diffusion vidéo non configurée pour cette église."); },
  async getLiveInput() { throw new VideoProviderError("not_configured", "Diffusion vidéo non configurée pour cette église."); },
  async deleteLiveInput() { throw new VideoProviderError("not_configured", "Diffusion vidéo non configurée pour cette église."); },
  async purgeRecordings() { return 0; },
};

/** Faux fournisseur en mémoire pour les tests et la démonstration locale (aucun réseau). */
export class FakeVideoProvider implements VideoProvider {
  readonly name = "fake";
  assets = new Map<string, VideoAsset>(); inputs = new Map<string, LiveInput>();
  private n = 0;
  async createDirectUpload(_opts: { maxDurationSec: number; title: string }) {
    const uid = `fake-asset-${++this.n}`;
    this.assets.set(uid, { uid, state: "processing", hlsUrl: null, thumbnailUrl: null, durationSec: null });
    return { uid, uploadUrl: `https://upload.fake.test/${uid}`, expiresAt: new Date(Date.now() + 30 * 60_000) };
  }
  /** Simule la fin du transcodage. */
  finish(uid: string, durationSec = 60) { this.assets.set(uid, { uid, state: "ready", hlsUrl: `https://cdn.fake.test/${uid}/video.m3u8`, thumbnailUrl: `https://cdn.fake.test/${uid}/thumb.jpg`, durationSec }); }
  async getAsset(uid: string) { const a = this.assets.get(uid); if (!a) throw new VideoProviderError("not_found", "Vidéo introuvable."); return a; }
  async deleteAsset(uid: string) { this.assets.delete(uid); }
  async createLiveInput(_opts: { title: string }) {
    const uid = `fake-live-${++this.n}`;
    const i = { uid, rtmpsUrl: "rtmps://live.fake.test:443/live/", streamKey: `cle-${uid}`, srtUrl: "srt://live.fake.test:778", srtStreamId: uid, srtPassphrase: `pass-${uid}`, hlsUrl: `https://cdn.fake.test/${uid}/live.m3u8` };
    this.inputs.set(uid, i); return i;
  }
  async getLiveInput(uid: string) { const i = this.inputs.get(uid); if (!i) throw new VideoProviderError("not_found", "Entrée de direct introuvable."); return i; }
  async deleteLiveInput(uid: string) { this.inputs.delete(uid); }
  async purgeRecordings(_before: Date) { return 0; }
}

type Fetcher = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/** Qualité « plus » : Mux n'accepte pas la qualité « basic » pour le direct. */
const QUALITY = "plus";

type MuxPlayback = { id: string; policy: string };
type MuxLiveStream = { id: string; stream_key: string; playback_ids?: MuxPlayback[] };
type MuxAsset = { id: string; status: "preparing" | "ready" | "errored"; duration?: number; playback_ids?: MuxPlayback[]; passthrough?: string; live_stream_id?: string; created_at?: string };

/**
 * Mux Video — **NON VÉRIFIÉ contre un vrai compte** : écrit d'après le SDK officiel `@mux/mux-node` 15.5.1 (formes des requêtes et des réponses).
 * Les tests n'utilisent qu'un faux `fetch`. Variables : MUX_TOKEN_ID, MUX_TOKEN_SECRET ; MUX_TEST_MODE=1 pour des directs d'essai gratuits
 * (filigrane Mux, 5 minutes au plus). La clé d'émission est relue chez Mux à la demande, jamais conservée.
 */
export class MuxProvider implements VideoProvider {
  readonly name = "mux";
  constructor(private cfg: { tokenId: string; tokenSecret: string; church: string; test?: boolean }, private fetcher: Fetcher = fetch as unknown as Fetcher) {}
  /** Marque nos enregistrements : le nettoyage ne touche jamais aux autres vidéos du compte Mux. */
  private get tag() { return `jctv-live:${this.cfg.church}`; }
  private async call<T>(path: string, method = "GET", body?: object): Promise<T> {
    const authorization = "Basic " + Buffer.from(`${this.cfg.tokenId}:${this.cfg.tokenSecret}`).toString("base64");
    const res = await this.fetcher("https://api.mux.com/video/v1" + path, { method, headers: { authorization, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    if (res.status === 404) throw new VideoProviderError("not_found", "Vidéo introuvable.");
    if (!res.ok) throw new VideoProviderError("provider_error", `Le fournisseur vidéo a refusé la demande (${res.status}).`);
    if (res.status === 204) return undefined as T;   // suppressions : pas de contenu
    return ((await res.json()) as { data: T }).data;
  }
  private hls(ids: MuxPlayback[] | undefined) {
    const id = ids?.find((p) => p.policy === "public")?.id;
    return id ? `https://stream.mux.com/${id}.m3u8` : null;
  }
  /** `uid` renvoyé = identifiant de l'envoi ; `getAsset` le suit jusqu'à la vidéo. */
  async createDirectUpload(o: { maxDurationSec: number; title: string }) {
    const r = await this.call<{ id: string; url: string; timeout: number }>("/uploads", "POST", {
      cors_origin: "*", timeout: 1800, new_asset_settings: { playback_policies: ["public"], video_quality: QUALITY, meta: { title: o.title.slice(0, 120) } },
    });
    return { uid: r.id, uploadUrl: r.url, expiresAt: new Date(Date.now() + r.timeout * 1000) };
  }
  private async assetIdOf(uploadId: string) { return (await this.call<{ asset_id?: string }>(`/uploads/${encodeURIComponent(uploadId)}`)).asset_id; }
  async getAsset(uid: string): Promise<VideoAsset> {
    const assetId = await this.assetIdOf(uid);
    if (!assetId) return { uid, state: "processing", hlsUrl: null, thumbnailUrl: null, durationSec: null };
    const a = await this.call<MuxAsset>(`/assets/${encodeURIComponent(assetId)}`);
    const state: AssetState = a.status === "errored" ? "error" : a.status === "ready" ? "ready" : "processing";
    const playback = a.playback_ids?.find((p) => p.policy === "public")?.id;
    return { uid, state, hlsUrl: state === "ready" ? this.hls(a.playback_ids) : null, thumbnailUrl: playback ? `https://image.mux.com/${playback}/thumbnail.jpg` : null, durationSec: a.duration ? Math.round(a.duration) : null };
  }
  async deleteAsset(uid: string) {
    const assetId = await this.assetIdOf(uid);
    if (assetId) await this.call(`/assets/${encodeURIComponent(assetId)}`, "DELETE");
  }
  private liveInput(r: MuxLiveStream): LiveInput {
    const hlsUrl = this.hls(r.playback_ids);
    if (!hlsUrl) throw new VideoProviderError("provider_error", "Le fournisseur vidéo n'a pas donné d'adresse de lecture.");
    return { uid: r.id, rtmpsUrl: "rtmps://global-live.mux.com:443/app", streamKey: r.stream_key, hlsUrl };
  }
  async createLiveInput(o: { title: string }) {
    const title = o.title.slice(0, 120);
    return this.liveInput(await this.call<MuxLiveStream>("/live-streams", "POST", {
      playback_policies: ["public"],
      new_asset_settings: { playback_policies: ["public"], video_quality: QUALITY, passthrough: this.tag },
      latency_mode: "standard",            // le plus tolérant aux réseaux faibles
      reconnect_window: 60,                // une coupure du téléphone ne termine pas le direct
      max_continuous_duration: 6 * 3600,   // garde-fou : un direct oublié ne tourne pas indéfiniment
      meta: { title },
      ...(this.cfg.test ? { test: true } : {}),
    }));
  }
  async getLiveInput(uid: string) { return this.liveInput(await this.call<MuxLiveStream>(`/live-streams/${encodeURIComponent(uid)}`)); }
  async deleteLiveInput(uid: string) { await this.call(`/live-streams/${encodeURIComponent(uid)}`, "DELETE"); }
  /** Mux ne supprime pas les enregistrements tout seul : la tâche quotidienne le fait (100 vidéos les plus récentes par page, 20 pages au plus). */
  async purgeRecordings(before: Date) {
    const old: string[] = [];
    for (let page = 1; page <= 20; page++) {
      const list = await this.call<MuxAsset[]>(`/assets?limit=100&page=${page}`);
      for (const a of list) if (a.passthrough === this.tag && a.created_at && Number(a.created_at) * 1000 < before.getTime()) old.push(a.id);
      if (list.length < 100) break;
    }
    for (const id of old) await this.call(`/assets/${encodeURIComponent(id)}`, "DELETE");
    return old.length;
  }
}

/** Choisit le fournisseur d'après l'environnement ; sans les deux variables Mux : aucun fournisseur (fonction désactivée). */
export function videoProviderFromEnv(env: Record<string, string | undefined> = process.env): VideoProvider {
  if (env.MUX_TOKEN_ID && env.MUX_TOKEN_SECRET)
    return new MuxProvider({ tokenId: env.MUX_TOKEN_ID, tokenSecret: env.MUX_TOKEN_SECRET, church: env.CHURCH_SLUG ?? "eglise", test: env.MUX_TEST_MODE === "1" });
  return noVideoProvider;
}
