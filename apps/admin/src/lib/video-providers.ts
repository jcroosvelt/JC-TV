/**
 * Architecture du Lot 9B (vidéo) — INTERFACE seulement, aucun fournisseur réel n'est branché par défaut.
 * Deux usages, un même fournisseur :
 *   1. Téléversement : l'administrateur envoie un fichier vidéo depuis le tableau de bord ; il est transcodé et diffusé en HLS (replay / « diffusion » d'une vidéo préenregistrée).
 *   2. Direct caméra : l'administrateur émet depuis son navigateur (WebRTC/WHIP) ou un logiciel (RTMPS) ; les fidèles regardent en HLS.
 * Principe de sécurité : le fichier vidéo ne passe JAMAIS par Vercel (limite de taille de corps de requête) ; le navigateur l'envoie directement
 * au fournisseur avec une adresse à usage unique créée côté serveur. Aucune clé de fournisseur n'est jamais renvoyée au navigateur ni à l'app.
 * Voir docs/VIDEO.md et ADR-019.
 */
export type AssetState = "processing" | "ready" | "error";
export interface VideoAsset { uid: string; state: AssetState; hlsUrl: string | null; thumbnailUrl: string | null; durationSec: number | null }
export interface DirectUpload { uid: string; uploadUrl: string; expiresAt: Date }
/** Entrée de direct. RTMPS : OBS et la plupart des régies/encodeurs. SRT : régies récentes (ATEM Mini Pro, vMix, encodeurs matériels). WHIP : navigateur. */
export interface LiveInput { uid: string; rtmpsUrl: string; streamKey: string; whipUrl: string; hlsUrl: string; srtUrl?: string; srtStreamId?: string; srtPassphrase?: string }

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
    const i = { uid, rtmpsUrl: "rtmps://live.fake.test:443/live/", streamKey: `cle-${uid}`, srtUrl: "srt://live.fake.test:778", srtStreamId: uid, srtPassphrase: `pass-${uid}`, whipUrl: `https://live.fake.test/${uid}/whip`, hlsUrl: `https://cdn.fake.test/${uid}/live.m3u8` };
    this.inputs.set(uid, i); return i;
  }
  async getLiveInput(uid: string) { const i = this.inputs.get(uid); if (!i) throw new VideoProviderError("not_found", "Entrée de direct introuvable."); return i; }
  async deleteLiveInput(uid: string) { this.inputs.delete(uid); }
}

type Fetcher = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/**
 * Cloudflare Stream — **NON VÉRIFIÉ** : écrit d'après la documentation publique, jamais exécuté contre un vrai compte
 * (aucun compte Cloudflare n'a été créé, décision du propriétaire en attente). Les tests n'utilisent qu'un faux `fetch`
 * et ne prouvent que la forme des requêtes. À valider avec un compte réel avant toute utilisation.
 * Variables : CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_STREAM_TOKEN (droit « Stream : Edit » uniquement), CLOUDFLARE_STREAM_CUSTOMER_CODE.
 */
type CfLiveInput = { uid: string; rtmps: { url: string; streamKey: string }; srt?: { url: string; streamId: string; passphrase: string }; webRTC?: { url: string } };
export class CloudflareStreamProvider implements VideoProvider {
  readonly name = "cloudflare";
  constructor(private cfg: { accountId: string; token: string; customerCode: string }, private fetcher: Fetcher = fetch as unknown as Fetcher) {}
  private base() { return `https://api.cloudflare.com/client/v4/accounts/${this.cfg.accountId}/stream`; }
  private async call<T>(path: string, method = "GET", body?: object): Promise<T> {
    const res = await this.fetcher(this.base() + path, { method, headers: { authorization: `Bearer ${this.cfg.token}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    if (res.status === 404) throw new VideoProviderError("not_found", "Vidéo introuvable.");
    if (!res.ok) throw new VideoProviderError("provider_error", `Le fournisseur vidéo a refusé la demande (${res.status}).`);
    return ((await res.json()) as { result: T }).result;
  }
  private hls(uid: string) { return `https://customer-${this.cfg.customerCode}.cloudflarestream.com/${uid}/manifest/video.m3u8`; }
  async createDirectUpload(o: { maxDurationSec: number; title: string }) {
    const r = await this.call<{ uid: string; uploadURL: string }>("/direct_upload", "POST", { maxDurationSeconds: o.maxDurationSec, meta: { name: o.title.slice(0, 120) }, requireSignedURLs: false });
    return { uid: r.uid, uploadUrl: r.uploadURL, expiresAt: new Date(Date.now() + 30 * 60_000) };
  }
  async getAsset(uid: string) {
    const r = await this.call<{ uid: string; status: { state: string }; readyToStream: boolean; duration?: number; thumbnail?: string }>(`/${encodeURIComponent(uid)}`);
    const state: AssetState = r.status.state === "error" ? "error" : r.readyToStream || r.status.state === "ready" ? "ready" : "processing";
    return { uid: r.uid, state, hlsUrl: state === "ready" ? this.hls(r.uid) : null, thumbnailUrl: r.thumbnail ?? null, durationSec: r.duration && r.duration > 0 ? Math.round(r.duration) : null };
  }
  async deleteAsset(uid: string) { await this.call(`/${encodeURIComponent(uid)}`, "DELETE"); }
  private liveInput(r: CfLiveInput): LiveInput {
    return { uid: r.uid, rtmpsUrl: r.rtmps.url, streamKey: r.rtmps.streamKey, whipUrl: r.webRTC?.url ?? "", hlsUrl: `https://customer-${this.cfg.customerCode}.cloudflarestream.com/${r.uid}/manifest/video.m3u8`,
      ...(r.srt ? { srtUrl: r.srt.url, srtStreamId: r.srt.streamId, srtPassphrase: r.srt.passphrase } : {}) };
  }
  async createLiveInput(o: { title: string }) {
    return this.liveInput(await this.call<CfLiveInput>("/live_inputs", "POST", { meta: { name: o.title.slice(0, 120) }, recording: { mode: "automatic" }, deleteRecordingAfterDays: 30 }));
  }
  async getLiveInput(uid: string) { return this.liveInput(await this.call<CfLiveInput>(`/live_inputs/${encodeURIComponent(uid)}`)); }
  async deleteLiveInput(uid: string) { await this.call(`/live_inputs/${encodeURIComponent(uid)}`, "DELETE"); }
}

/** Choisit le fournisseur d'après l'environnement ; sans configuration complète : aucun fournisseur (fonction désactivée). */
export function videoProviderFromEnv(env: Record<string, string | undefined> = process.env): VideoProvider {
  if (env.VIDEO_PROVIDER === "cloudflare" && env.CLOUDFLARE_ACCOUNT_ID && env.CLOUDFLARE_STREAM_TOKEN && env.CLOUDFLARE_STREAM_CUSTOMER_CODE)
    return new CloudflareStreamProvider({ accountId: env.CLOUDFLARE_ACCOUNT_ID, token: env.CLOUDFLARE_STREAM_TOKEN, customerCode: env.CLOUDFLARE_STREAM_CUSTOMER_CODE });
  return noVideoProvider;
}
