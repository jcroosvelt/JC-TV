import { z } from "zod";
import { withChurch } from "./db";
import { AuthError, requirePermission, type SessionInfo } from "./auth";
import { videoProviderFromEnv, VideoProviderError, type LiveInput, type VideoProvider } from "./video-providers";

/**
 * Direct vidéo « professionnel » : OBS, régie vidéo (ATEM, vMix…) ou encodeur envoient RTMPS/SRT à un fournisseur (Cloudflare Stream) ;
 * les fidèles regardent en HLS dans l'app. Tant qu'aucun fournisseur n'est configuré, tout reste désactivé avec un message clair.
 * La clé d'émission est un SECRET : jamais stockée, jamais journalisée, relue chez le fournisseur et réservée à `media.write`.
 */
let provider: VideoProvider | null = null;
export const getVideoProvider = () => (provider ??= videoProviderFromEnv());
export const setVideoProvider = (p: VideoProvider | null) => { provider = p; };

const Input = z.object({ title: z.string().trim().min(1).max(200), rights: z.string().trim().min(1, "Les droits d'usage sont obligatoires.").max(500), scheduledAt: z.string().datetime({ offset: true }).nullable().default(null) }).strict();
const bad = (m = "Requête invalide.") => new AuthError(400, m);
const uuid = (id: string) => { if (!z.string().uuid().safeParse(id).success) throw new AuthError(404, "Entrée de direct introuvable."); };

/** Les erreurs du fournisseur deviennent des réponses claires (jamais de détail technique ni de clé). */
function wrap(e: unknown): never {
  if (e instanceof VideoProviderError) throw new AuthError(e.code === "not_configured" ? 503 : e.code === "not_found" ? 404 : 502, e.message);
  throw e;
}

export const videoStatus = (actor: SessionInfo) => { requirePermission(actor, "media.write"); const p = getVideoProvider(); return { configured: p.name !== "none", provider: p.name }; };

export async function listLiveInputs(actor: SessionInfo) {
  requirePermission(actor, "media.write");
  return withChurch(actor.churchId, async (tx) => (await tx.query(
    `SELECT i.id, i.provider, i.created_at AS "createdAt", m.id AS "mediaId", m.title, m.status, m.live_status AS "liveStatus", m.playback_url AS "playbackUrl"
       FROM live_inputs i JOIN media_items m ON m.id = i.media_id ORDER BY i.created_at DESC LIMIT 50`)).rows);
}

/** Crée l'entrée chez le fournisseur + un direct « brouillon » dans les médias. Renvoie une seule fois l'adresse et la clé d'émission. */
export async function createLiveInputFor(actor: SessionInfo, raw: unknown): Promise<{ id: string; mediaId: string; ingest: LiveInput }> {
  requirePermission(actor, "media.write");
  const p = Input.safeParse(raw);
  if (!p.success) throw bad(p.error.issues[0]?.message);
  const prov = getVideoProvider();
  let ingest: LiveInput;
  try { ingest = await prov.createLiveInput({ title: p.data.title }); } catch (e) { wrap(e); }
  try {
    return await withChurch(actor.churchId, async (tx) => {
      const m = (await tx.query(
        `INSERT INTO media_items(church_id,kind,media_type,title,playback_url,rights,live_status,scheduled_at,status,created_by)
         VALUES ($1,'live','video',$2,$3,$4,'scheduled',$5,'draft',$6) RETURNING id`,
        [actor.churchId, p.data.title, ingest.hlsUrl, p.data.rights, p.data.scheduledAt, actor.userId])).rows[0];
      const i = (await tx.query("INSERT INTO live_inputs(church_id,media_id,provider,provider_uid,created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id", [actor.churchId, m.id, prov.name, ingest.uid, actor.userId])).rows[0];
      await tx.query("INSERT INTO audit_logs(church_id,actor_user_id,action,entity,entity_id) VALUES ($1,$2,'live_input.create','live_input',$3)", [actor.churchId, actor.userId, i.id]);
      return { id: i.id as string, mediaId: m.id as string, ingest };
    });
  } catch (e) {
    await prov.deleteLiveInput(ingest.uid).catch(() => undefined);   // pas d'entrée orpheline (et donc de coût) chez le fournisseur
    throw e;
  }
}

/** Adresse et clé d'émission pour OBS / la régie (relues chez le fournisseur, jamais enregistrées chez nous). */
export async function getIngest(actor: SessionInfo, id: string): Promise<LiveInput> {
  requirePermission(actor, "media.write");
  uuid(id);
  const row = await withChurch(actor.churchId, async (tx) => (await tx.query("SELECT provider, provider_uid FROM live_inputs WHERE id = $1", [id])).rows[0]);
  if (!row) throw new AuthError(404, "Entrée de direct introuvable.");
  const prov = getVideoProvider();
  if (row.provider !== prov.name) throw new AuthError(503, "Cette entrée appartient à un autre fournisseur que celui configuré.");
  try { return await prov.getLiveInput(row.provider_uid); } catch (e) { wrap(e); }
}

/** Supprime l'entrée chez le fournisseur (plus de coût) puis chez nous ; le direct associé est archivé (l'historique reste). */
export async function deleteLiveInputFor(actor: SessionInfo, id: string): Promise<void> {
  requirePermission(actor, "media.write");
  uuid(id);
  const row = await withChurch(actor.churchId, async (tx) => (await tx.query("SELECT provider, provider_uid, media_id FROM live_inputs WHERE id = $1", [id])).rows[0]);
  if (!row) throw new AuthError(404, "Entrée de direct introuvable.");
  const prov = getVideoProvider();
  if (row.provider === prov.name) { try { await prov.deleteLiveInput(row.provider_uid); } catch (e) { if (!(e instanceof VideoProviderError && e.code === "not_found")) wrap(e); } }
  await withChurch(actor.churchId, async (tx) => {
    await tx.query("UPDATE media_items SET status = 'archived', live_status = 'ended', updated_at = now() WHERE id = $1", [row.media_id]);
    await tx.query("DELETE FROM live_inputs WHERE id = $1", [id]);
    await tx.query("INSERT INTO audit_logs(church_id,actor_user_id,action,entity,entity_id) VALUES ($1,$2,'live_input.delete','live_input',$3)", [actor.churchId, actor.userId, id]);
  });
}
