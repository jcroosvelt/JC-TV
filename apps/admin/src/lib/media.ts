import { z } from "zod";
import { withChurch } from "./db";
import { liveStarted } from "./auto-notify";
import { isYoutubeHost, youtubeId, youtubeUrl } from "./youtube";
import { refreshYoutubeLives } from "./youtube-live";
import { AuthError, requirePermission, type SessionInfo } from "./auth";

const httpsUrl = z.string().trim().max(2000).regex(/^https:\/\/[^\s]+$/, "Adresse https obligatoire.");
/** Lien YouTube → adresse canonique (identifiant validé) ; un lien d'un autre site reste inchangé. */
const playUrl = httpsUrl.transform((u, ctx) => {
  if (!isYoutubeHost(u)) return u;
  const id = youtubeId(u);
  if (!id) { ctx.addIssue({ code: "custom", message: "Lien YouTube non reconnu (collez l'adresse de la vidéo ou du direct)." }); return z.NEVER; }
  return youtubeUrl(id);
});
const Fields = {
  kind: z.enum(["live", "radio", "teaching"]),
  mediaType: z.enum(["video", "audio"]),
  title: z.string().trim().min(1).max(200),
  description: z.string().max(5000),
  speaker: z.string().trim().max(200),
  playbackUrl: playUrl,
  thumbnailUrl: httpsUrl.nullable(),
  rights: z.string().trim().min(1, "Les droits d'usage sont obligatoires.").max(500),
  liveStatus: z.enum(["scheduled", "live", "ended"]),
  scheduledAt: z.string().datetime({ offset: true }).nullable(),
  status: z.enum(["draft", "published", "archived"]),
};
export const MediaInput = z.object({
  kind: Fields.kind, mediaType: Fields.mediaType.default("video"), title: Fields.title, description: Fields.description.default(""),
  speaker: Fields.speaker.default(""), playbackUrl: Fields.playbackUrl, thumbnailUrl: Fields.thumbnailUrl.default(null),
  rights: Fields.rights, liveStatus: Fields.liveStatus.optional(), scheduledAt: Fields.scheduledAt.default(null), status: Fields.status.default("draft"),
}).strict();
const Patch = z.object({
  mediaType: Fields.mediaType, title: Fields.title, description: Fields.description, speaker: Fields.speaker, playbackUrl: Fields.playbackUrl,
  thumbnailUrl: Fields.thumbnailUrl, rights: Fields.rights, liveStatus: Fields.liveStatus, scheduledAt: Fields.scheduledAt, status: Fields.status,
}).partial().strict();   // le type (kind) ne change pas après création

const bad = (m = "Requête invalide.") => new AuthError(400, m);
const cols = `id, kind, CASE WHEN playback_url ~ '^https://www\\.youtube\\.com/watch\\?v=' THEN 'youtube' ELSE 'hls' END AS provider, media_type AS "mediaType", title, description, speaker, playback_url AS "playbackUrl", thumbnail_url AS "thumbnailUrl",
  rights, live_status AS "liveStatus", scheduled_at AS "scheduledAt", status, published_at AS "publishedAt", created_at AS "createdAt"`;

/** Membres : médias publiés. media.write + all : tout. Les directs en cours d'abord. */
export async function listMedia(actor: SessionInfo, opts: { all?: boolean; kind?: string } = {}) {
  const all = !!opts.all && actor.permissions.includes("media.write");
  if (opts.kind && !Fields.kind.safeParse(opts.kind).success) throw bad("Type inconnu.");
  if (!opts.kind || opts.kind === "live") await refreshYoutubeLives(actor.churchId).catch(() => 0);   // ferme les directs YouTube terminés (voir youtube-live.ts)
  return withChurch(actor.churchId, async (tx) => (await tx.query(
    `SELECT ${cols} FROM media_items WHERE ($1::text IS NULL OR kind = $1) ${all ? "" : "AND status = 'published'"}
      ORDER BY (live_status = 'live') DESC NULLS LAST, COALESCE(scheduled_at, published_at, created_at) DESC LIMIT 300`, [opts.kind ?? null])).rows);
}

export async function createMedia(actor: SessionInfo, raw: unknown) {
  requirePermission(actor, "media.write");
  const p = MediaInput.safeParse(raw);
  if (!p.success) throw bad(p.error.issues[0]?.message);
  const d = p.data;
  if (d.kind === "live" && !d.liveStatus) throw bad("État du direct requis (scheduled, live ou ended).");
  if (d.kind !== "live" && d.liveStatus) throw bad("L'état de direct ne concerne que les directs.");
  const created = await withChurch(actor.churchId, async (tx) => {
    const row = (await tx.query(
      `INSERT INTO media_items(church_id,kind,media_type,title,description,speaker,playback_url,thumbnail_url,rights,live_status,scheduled_at,status,published_at,created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12, CASE WHEN $12='published' THEN now() END, $13) RETURNING ${cols}`,
      [actor.churchId, d.kind, d.mediaType, d.title, d.description, d.speaker, d.playbackUrl, d.thumbnailUrl, d.rights, d.liveStatus ?? null, d.scheduledAt, d.status, actor.userId])).rows[0];
    await tx.query("INSERT INTO audit_logs(church_id,actor_user_id,action,entity,entity_id) VALUES ($1,$2,'media.create','media',$3)", [actor.churchId, actor.userId, row.id]);
    return row;
  });
  await liveStarted(actor.churchId, created);
  return created;
}

export async function updateMedia(actor: SessionInfo, id: string, raw: unknown) {
  requirePermission(actor, "media.write");
  if (!z.string().uuid().safeParse(id).success) throw new AuthError(404, "Média introuvable.");
  const p = Patch.safeParse(raw);
  if (!p.success) throw bad(p.error.issues[0]?.message);
  const d = p.data;
  const has = (k: keyof typeof d) => k in d;
  const { row: updated, started } = await withChurch(actor.churchId, async (tx) => {
    const cur = (await tx.query("SELECT kind, live_status, status FROM media_items WHERE id = $1 FOR UPDATE", [id])).rows[0];
    if (!cur) throw new AuthError(404, "Média introuvable.");
    if (d.liveStatus && cur.kind !== "live") throw bad("L'état de direct ne concerne que les directs.");
    const row = (await tx.query(
      `UPDATE media_items SET media_type = COALESCE($2,media_type), title = COALESCE($3,title), description = COALESCE($4,description),
         speaker = COALESCE($5,speaker), playback_url = COALESCE($6,playback_url),
         thumbnail_url = CASE WHEN $7 THEN $8 ELSE thumbnail_url END, rights = COALESCE($9,rights), live_status = COALESCE($10,live_status), live_end_checks = CASE WHEN $10::text IS NOT NULL THEN 0 ELSE live_end_checks END,
         scheduled_at = CASE WHEN $11 THEN $12::timestamptz ELSE scheduled_at END, status = COALESCE($13,status),
         published_at = CASE WHEN COALESCE($13,status)='published' AND published_at IS NULL THEN now() ELSE published_at END, updated_at = now()
       WHERE id = $1 RETURNING ${cols}`,
      [id, d.mediaType ?? null, d.title ?? null, d.description ?? null, d.speaker ?? null, d.playbackUrl ?? null, has("thumbnailUrl"), d.thumbnailUrl ?? null,
       d.rights ?? null, d.liveStatus ?? null, has("scheduledAt"), d.scheduledAt ?? null, d.status ?? null])).rows[0];
    await tx.query("INSERT INTO audit_logs(church_id,actor_user_id,action,entity,entity_id) VALUES ($1,$2,'media.update','media',$3)", [actor.churchId, actor.userId, id]);
    return { row, started: cur.live_status !== "live" || cur.status !== "published" };     // pas de notification pour une simple correction
  });
  if (started) await liveStarted(actor.churchId, updated);
  return updated;
}
