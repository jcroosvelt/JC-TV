import { randomBytes } from "node:crypto";
import { z } from "zod";
import { withChurch, type Tx } from "./db";
import { AuthError, requirePermission, type SessionInfo } from "./auth";

/** Fenêtre de lecture proposée aux auditeurs (segments les plus récents). */
export const PLAYLIST_SEGMENTS = 6;
/** Segments conservés derrière la fenêtre (auditeurs en retard) ; le reste est purgé. */
export const KEEP_SEGMENTS = 20;
/** Sans nouveau son pendant ce délai, une diffusion est considérée comme abandonnée (navigateur fermé…). */
export const STALE_SECONDS = 120;
/** Après la fin d'une diffusion, le son reste ce court délai (auditeurs en retard) puis est effacé de la base. */
export const GRACE_SECONDS = 60;
/** Le direct n'est annoncé aux auditeurs qu'une fois ce nombre de morceaux disponibles : le lecteur a ainsi une réserve et ne saccade pas. */
export const MIN_START_SEGMENTS = 3;
export const MAX_SEGMENT_BYTES = 250_000;
/** Mode « liste de lecture » : plafonds (base Neon limitée) et durée de vie après la publication. */
export const MAX_PLAYLIST_BYTES = 60_000_000;
export const MAX_PLAYLIST_SEGMENTS = 4000;
export const MAX_PLAYLIST_TRACKS = 10;
export const PLAYLIST_EXTRA_MINUTES = 20;

const bad = (m = "Requête invalide.") => new AuthError(400, m);
const audit = (tx: Tx, a: SessionInfo, action: string, id: string) =>
  tx.query("INSERT INTO audit_logs(church_id,actor_user_id,action,entity,entity_id) VALUES ($1,$2,$3,'live_audio',$4)", [a.churchId, a.userId, action, id]);

/**
 * Étiquette ID3 exigée par la norme HLS pour l'audio « empaqueté » (MP3 brut) : horodatage de début du segment en 90 kHz.
 * Sans elle, certains lecteurs ne savent pas recoller les segments.
 */
export function id3Timestamp(startMs: number): Buffer {
  const ts = Buffer.alloc(8); ts.writeBigUInt64BE(BigInt(Math.round(startMs * 90)) & 0x1ffffffffn);
  const owner = Buffer.from("com.apple.streaming.transportStreamTimestamp\0", "latin1");
  const body = Buffer.concat([owner, ts]);
  const frame = Buffer.concat([Buffer.from("PRIV", "latin1"), Buffer.from([(body.length >>> 24) & 255, (body.length >>> 16) & 255, (body.length >>> 8) & 255, body.length & 255]), Buffer.from([0, 0]), body]);
  const n = frame.length;
  const size = Buffer.from([(n >>> 21) & 127, (n >>> 14) & 127, (n >>> 7) & 127, n & 127]);   // taille « synchsafe » (7 bits par octet)
  return Buffer.concat([Buffer.from("ID3", "latin1"), Buffer.from([3, 0, 0]), size, frame]);
}

/** Un segment MP3 valide commence par une synchronisation de trame (0xFF 0xE0/0xF0…) ou par une étiquette ID3. */
export function looksLikeMp3(b: Buffer): boolean {
  return b.length > 4 && ((b[0] === 0xff && (b[1]! & 0xe0) === 0xe0) || b.subarray(0, 3).toString("latin1") === "ID3");
}

export type LiveAudioState = { id: string; mediaId: string; mode: "live" | "playlist"; startedAt: string; readyAt: string | null; expiresAt: string | null; lastSeq: number | null; lastSegmentAt: string | null } | null;

/** Efface le son des diffusions terminées depuis plus de GRACE_SECONDS : rien n'est conservé une fois la lecture finie. */
export async function purgeEndedAudio(tx: Tx): Promise<number> {
  const r = await tx.query(
    `DELETE FROM live_audio_segments g USING live_audio_sessions s
      WHERE g.session_id = s.id AND s.status = 'ended' AND s.ended_at < now() - make_interval(secs => $1)`, [GRACE_SECONDS]);
  return r.rowCount ?? 0;
}

async function endStale(tx: Tx, churchId: string) {
  const r = await tx.query(
    `UPDATE live_audio_sessions SET status = 'ended', ended_at = now()
      WHERE church_id = $1 AND status = 'live' AND (
              (mode = 'live' AND COALESCE(last_segment_at, started_at) < now() - make_interval(secs => $2))
           OR (mode = 'playlist' AND ready_at IS NULL AND COALESCE(last_segment_at, started_at) < now() - make_interval(secs => $2))
           OR (mode = 'playlist' AND ready_at IS NOT NULL AND expires_at < now()))
      RETURNING id, media_id`, [churchId, STALE_SECONDS]);
  for (const s of r.rows) await tx.query("UPDATE media_items SET status = 'draft', updated_at = now() WHERE id = $1", [s.media_id]);
  await purgeEndedAudio(tx);
}

export async function currentLiveAudio(actor: SessionInfo): Promise<LiveAudioState> {
  requirePermission(actor, "media.write");
  return withChurch(actor.churchId, async (tx) => {
    await endStale(tx, actor.churchId);
    const r = (await tx.query(
      `SELECT s.id, s.media_id AS "mediaId", s.mode, s.started_at AS "startedAt", s.ready_at AS "readyAt", s.expires_at AS "expiresAt", s.last_segment_at AS "lastSegmentAt", (SELECT max(seq) FROM live_audio_segments g WHERE g.session_id = s.id)::int AS "lastSeq"
         FROM live_audio_sessions s WHERE s.status = 'live'`)).rows[0];
    return r ?? null;
  });
}

/** Démarre la diffusion : crée la radio « en direct » visible par les fidèles (adresse HLS publique à clé secrète). */
export async function startLiveAudio(actor: SessionInfo, raw: unknown, origin: string) {
  requirePermission(actor, "media.write");
  const p = z.object({ title: z.string().trim().min(1).max(200), mode: z.enum(["live", "playlist"]).default("live") }).strict().safeParse(raw);
  if (!p.success) throw bad("Titre requis.");
  const key = randomBytes(24).toString("base64url");
  return withChurch(actor.churchId, async (tx) => {
    await endStale(tx, actor.churchId);
    if ((await tx.query("SELECT 1 FROM live_audio_sessions WHERE status = 'live'")).rows[0]) throw new AuthError(409, "Une diffusion est déjà en cours.");
    await tx.query("DELETE FROM live_audio_sessions WHERE status = 'ended' AND ended_at < now() - interval '1 day'");
    const url = `${origin}/api/live-audio/${key}/index.m3u8`;
    const media = (await tx.query(
      `INSERT INTO media_items(church_id,kind,media_type,title,description,rights,playback_url,status,published_at,created_by)
       VALUES ($1,'radio','audio',$2,'Diffusion en direct depuis le tableau de bord.',$3,$4,'draft',NULL,$5) RETURNING id`,
      [actor.churchId, p.data.title, "Diffusion en direct de l'église (voix et sons dont l'église détient les droits)", url, actor.userId])).rows[0];
    const s = (await tx.query("INSERT INTO live_audio_sessions(church_id,media_id,stream_key,started_by,mode) VALUES ($1,$2,$3,$4,$5) RETURNING id", [actor.churchId, media.id, key, actor.userId, p.data.mode])).rows[0];
    await audit(tx, actor, "live_audio.start", s.id);
    return { id: s.id as string, mediaId: media.id as string };
  });
}

export async function addSegment(actor: SessionInfo, sessionId: string, seq: number, durationMs: number, bytes: Buffer, discontinuity = false) {
  requirePermission(actor, "media.write");
  if (!z.string().uuid().safeParse(sessionId).success || !Number.isSafeInteger(seq) || seq < 0 || !Number.isFinite(durationMs) || durationMs < 100 || durationMs > 15000) throw bad("Segment invalide.");
  if (bytes.length > MAX_SEGMENT_BYTES) throw new AuthError(400, "Segment trop gros.");
  if (!looksLikeMp3(bytes)) throw bad("Segment audio invalide (MP3 attendu).");
  return withChurch(actor.churchId, async (tx) => {
    const s = (await tx.query("SELECT id, mode, ready_at FROM live_audio_sessions WHERE id = $1 AND status = 'live' FOR UPDATE", [sessionId])).rows[0];
    if (!s) throw new AuthError(404, "Aucune diffusion en cours.");
    const playlist = s.mode === "playlist";
    if (playlist && s.ready_at) throw new AuthError(409, "La liste est déjà publiée.");
    if (!playlist && durationMs < 1000) throw bad("Segment invalide.");
    const last = (await tx.query("SELECT seq, start_ms + duration_ms AS end_ms FROM live_audio_segments WHERE session_id = $1 ORDER BY seq DESC LIMIT 1", [sessionId])).rows[0];
    if (last && seq <= Number(last.seq)) return { seq, duplicate: true };                      // renvoi après une coupure réseau : idempotent
    if (last ? seq !== Number(last.seq) + 1 : seq !== 0) throw new AuthError(409, "Segment hors séquence.");
    if (playlist) {
      const tot = (await tx.query("SELECT count(*)::int AS n, COALESCE(sum(octet_length(data)),0)::bigint AS b FROM live_audio_segments WHERE session_id = $1", [sessionId])).rows[0];
      if (discontinuity) {
        const tracks = (await tx.query("SELECT count(*)::int AS n FROM live_audio_segments WHERE session_id = $1 AND discontinuity", [sessionId])).rows[0].n;
        if (tracks >= MAX_PLAYLIST_TRACKS) throw new AuthError(400, `Dix morceaux au maximum par diffusion.`);
      }
      if (tot.n >= MAX_PLAYLIST_SEGMENTS || Number(tot.b) + bytes.length > MAX_PLAYLIST_BYTES) throw new AuthError(400, "Liste trop longue (60 Mo maximum).");
    }
    await tx.query("INSERT INTO live_audio_segments(church_id,session_id,seq,start_ms,duration_ms,data,discontinuity) VALUES ($1,$2,$3,$4,$5,$6,$7)",
      [actor.churchId, sessionId, seq, last ? Number(last.end_ms) : 0, Math.round(durationMs), bytes, playlist && discontinuity]);
    if (!playlist) await tx.query("DELETE FROM live_audio_segments WHERE session_id = $1 AND seq < $2", [sessionId, seq - KEEP_SEGMENTS]);
    await tx.query("UPDATE live_audio_sessions SET last_segment_at = now() WHERE id = $1", [sessionId]);
    if (!playlist && seq === MIN_START_SEGMENTS - 1) await tx.query("UPDATE media_items SET status = 'published', published_at = now(), updated_at = now() WHERE id = (SELECT media_id FROM live_audio_sessions WHERE id = $1)", [sessionId]);
    return { seq, duplicate: false };
  });
}

/** Mode liste : tout est envoyé, on publie. La diffusion expire seule (durée totale + 20 min), puis le son est effacé. */
export async function readyLiveAudio(actor: SessionInfo, sessionId: string) {
  requirePermission(actor, "media.write");
  if (!z.string().uuid().safeParse(sessionId).success) throw new AuthError(404, "Diffusion introuvable.");
  return withChurch(actor.churchId, async (tx) => {
    const s = (await tx.query("SELECT id, media_id, mode, ready_at FROM live_audio_sessions WHERE id = $1 AND status = 'live' FOR UPDATE", [sessionId])).rows[0];
    if (!s || s.mode !== "playlist") throw new AuthError(404, "Aucune liste en cours d'envoi.");
    if (s.ready_at) return { ok: true };
    const t = (await tx.query("SELECT count(*)::int AS n, COALESCE(sum(duration_ms),0)::bigint AS ms FROM live_audio_segments WHERE session_id = $1", [sessionId])).rows[0];
    if (!t.n) throw bad("Aucun son envoyé.");
    await tx.query("UPDATE live_audio_sessions SET ready_at = now(), expires_at = now() + make_interval(secs => $2) WHERE id = $1", [sessionId, Number(t.ms) / 1000 + PLAYLIST_EXTRA_MINUTES * 60]);
    await tx.query("UPDATE media_items SET status = 'published', published_at = now(), updated_at = now() WHERE id = $1", [s.media_id]);
    await audit(tx, actor, "live_audio.ready", sessionId);
    return { ok: true };
  });
}

export async function stopLiveAudio(actor: SessionInfo, sessionId: string) {
  requirePermission(actor, "media.write");
  if (!z.string().uuid().safeParse(sessionId).success) throw new AuthError(404, "Diffusion introuvable.");
  await withChurch(actor.churchId, async (tx) => {
    const s = (await tx.query("UPDATE live_audio_sessions SET status = 'ended', ended_at = now() WHERE id = $1 AND status = 'live' RETURNING media_id", [sessionId])).rows[0];
    if (!s) throw new AuthError(404, "Aucune diffusion en cours.");
    await tx.query("UPDATE media_items SET status = 'draft', updated_at = now() WHERE id = $1", [s.media_id]);
    await audit(tx, actor, "live_audio.stop", sessionId);
  });
}

const KEY = /^[A-Za-z0-9_-]{20,64}$/;

/** Liste de lecture HLS publique (clé secrète dans l'adresse). null = pas (encore) de son. */
export async function playlistFor(churchId: string, key: string): Promise<{ text: string; ended: boolean } | null> {
  if (!KEY.test(key)) return null;
  return withChurch(churchId, async (tx) => {
    await purgeEndedAudio(tx);
    const s = (await tx.query("SELECT id, status, mode, ready_at FROM live_audio_sessions WHERE stream_key = $1", [key])).rows[0];
    if (!s) return null;
    if (s.mode === "playlist") {
      if (!s.ready_at) return null;                                           // pas encore publiée
      const all = (await tx.query("SELECT seq, duration_ms, discontinuity FROM live_audio_segments WHERE session_id = $1 ORDER BY seq", [s.id])).rows;
      if (!all.length) return null;
      const tgt = Math.ceil(Math.max(...all.map((x) => Number(x.duration_ms))) / 1000);
      const out = ["#EXTM3U", "#EXT-X-VERSION:3", `#EXT-X-TARGETDURATION:${tgt}`, "#EXT-X-MEDIA-SEQUENCE:0", "#EXT-X-PLAYLIST-TYPE:VOD"];
      all.forEach((g, k) => { if (g.discontinuity && k > 0) out.push("#EXT-X-DISCONTINUITY"); out.push(`#EXTINF:${(Number(g.duration_ms) / 1000).toFixed(3)},`, `${Number(g.seq)}.mp3`); });
      out.push("#EXT-X-ENDLIST");
      return { text: out.join("\n") + "\n", ended: true };
    }
    const segs = (await tx.query("SELECT seq, duration_ms FROM live_audio_segments WHERE session_id = $1 ORDER BY seq DESC LIMIT $2", [s.id, PLAYLIST_SEGMENTS])).rows.reverse();
    if (segs.length === 0) return null;
    if (s.status === "live" && Number(segs[segs.length - 1]!.seq) < MIN_START_SEGMENTS - 1) return null;     // réserve de départ pas encore constituée
    const target = Math.ceil(Math.max(...segs.map((x) => Number(x.duration_ms))) / 1000);
    const ended = s.status === "ended";
    const lines = ["#EXTM3U", "#EXT-X-VERSION:3", `#EXT-X-TARGETDURATION:${target}`, `#EXT-X-MEDIA-SEQUENCE:${Number(segs[0]!.seq)}`];
    for (const g of segs) lines.push(`#EXTINF:${(Number(g.duration_ms) / 1000).toFixed(3)},`, `${Number(g.seq)}.mp3`);
    if (ended) lines.push("#EXT-X-ENDLIST");
    return { text: lines.join("\n") + "\n", ended };
  });
}

export async function segmentFor(churchId: string, key: string, seq: number): Promise<Buffer | null> {
  if (!KEY.test(key) || !Number.isSafeInteger(seq) || seq < 0) return null;
  return withChurch(churchId, async (tx) => {
    await purgeEndedAudio(tx);
    const r = (await tx.query(
      `SELECT g.data, g.start_ms FROM live_audio_segments g JOIN live_audio_sessions s ON s.id = g.session_id WHERE s.stream_key = $1 AND g.seq = $2`, [key, seq])).rows[0];
    return r ? Buffer.concat([id3Timestamp(Number(r.start_ms)), r.data as Buffer]) : null;
  });
}
