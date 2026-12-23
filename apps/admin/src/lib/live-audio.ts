import { randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import { withChurch, type Tx } from "./db";
import { radioStarted } from "./auto-notify";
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
/** Radio en file d'attente : un premier morceau est « antidaté » de ce délai pour que les auditeurs aient tout de suite 3 segments d'avance. */
export const QUEUE_BACKDATE_SECONDS = 18;
/** La radio s'arrête seule quand plus rien n'est à l'antenne ni en attente depuis ce délai. */
export const QUEUE_IDLE_SECONDS = 20;
/** Un morceau terminé depuis ce délai (auditeurs en retard) est effacé de la base. */
export const PLAYED_GRACE_SECONDS = 90;
/** Boucle : le serveur garde au moins cette avance de programme à l'antenne en recopiant les morceaux à répéter. */
export const LOOP_RUNWAY_SECONDS = 45;
/** « Passer au suivant » : ne coupe que ce qui n'a jamais été annoncé aux auditeurs (marge de sécurité). */
export const SKIP_MARGIN_SECONDS = 3;
/** Un morceau en attente ne peut être retiré que s'il passe à l'antenne dans plus de ce délai. */
export const REMOVE_MARGIN_SECONDS = 10;
/** Pause : durée visée d'un segment muet, et avance de silence gardée devant les auditeurs. */
export const SILENCE_MS = 5000;
export const SILENCE_RUNWAY_SECONDS = 8;
/** Une pause oubliée plus longtemps ferme la radio. */
export const MAX_PAUSE_MINUTES = 30;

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

export type LoopMode = "off" | "one" | "all";
export type TimelineRow = { a: number; p: number; d: number };
/** timeline (morceau à l'antenne seulement) : heure de passage (ms), position dans le morceau (ms) et durée de chaque segment ; totalMs : durée du morceau. */
export type QueueTrack = { itemId: string; seq: number; title: string; airAt: string; endsAt: string; state: "playing" | "queued" | "done"; copy?: boolean; totalMs?: number; timeline?: TimelineRow[] };
export type LiveAudioState = { id: string; mediaId: string; mode: "live" | "playlist"; startedAt: string; lastSeq: number | null; endMs: number; lastSegmentAt: string | null; loopMode?: LoopMode; pausedAt?: string | null; now?: string; queue?: QueueTrack[] } | null;

/** Efface le son des morceaux de la file terminés depuis PLAYED_GRACE_SECONDS : rien n'est gardé une fois la lecture finie. */
export async function purgePlayedTracks(tx: Tx): Promise<void> {
  await tx.query(
    `WITH del AS (
       DELETE FROM live_audio_segments g USING live_audio_sessions s
        WHERE g.session_id = s.id AND s.mode = 'playlist' AND s.status = 'live'
          AND (s.loop_mode = 'off' OR g.loop_src IS NOT NULL)   -- boucle active : les morceaux d'origine restent, seules les copies passées sont effacées
          AND g.seq < COALESCE((SELECT max(x.seq) FROM live_audio_segments x WHERE x.session_id = s.id AND x.discontinuity AND x.air_at < now() - make_interval(secs => $1)), 0)
        RETURNING g.session_id, g.seq, g.discontinuity)
     UPDATE live_audio_sessions s SET disc_dropped = s.disc_dropped + c.n
       FROM (SELECT session_id, count(*) FILTER (WHERE discontinuity AND seq > 0)::int AS n FROM del GROUP BY session_id) c
      WHERE s.id = c.session_id AND c.n > 0`, [PLAYED_GRACE_SECONDS]);
  await tx.query("DELETE FROM live_audio_segments WHERE silence AND air_at < now() - make_interval(secs => $1)", [PLAYED_GRACE_SECONDS]);
  await tx.query("DELETE FROM live_audio_parked p WHERE NOT EXISTS (SELECT 1 FROM live_audio_segments g WHERE g.session_id = p.session_id AND g.track_id = p.track_id)");
}

/** Efface le son des diffusions terminées depuis plus de GRACE_SECONDS : rien n'est conservé une fois la lecture finie. */
export async function purgeEndedAudio(tx: Tx): Promise<number> {
  const r = await tx.query(
    `DELETE FROM live_audio_segments g USING live_audio_sessions s
      WHERE g.session_id = s.id AND s.status = 'ended' AND s.ended_at < now() - make_interval(secs => $1)`, [GRACE_SECONDS]);
  await tx.query(
    `DELETE FROM live_audio_parked g USING live_audio_sessions s
      WHERE g.session_id = s.id AND s.status = 'ended' AND s.ended_at < now() - make_interval(secs => $1)`, [GRACE_SECONDS]);
  return r.rowCount ?? 0;
}

async function endStale(tx: Tx, churchId: string) {
  await topUpSilence(tx, churchId);
  await recycleLoops(tx, churchId);
  const r = await tx.query(
    `UPDATE live_audio_sessions SET status = 'ended', ended_at = now()
      WHERE church_id = $1 AND status = 'live' AND (
              (mode = 'live' AND COALESCE(last_segment_at, started_at) < now() - make_interval(secs => $2))
           OR (mode = 'playlist' AND paused_at IS NULL AND (started_at < now() - make_interval(secs => $2) OR EXISTS (SELECT 1 FROM live_audio_segments a WHERE a.session_id = live_audio_sessions.id))
               AND NOT EXISTS (SELECT 1 FROM live_audio_segments g WHERE g.session_id = live_audio_sessions.id
                                  AND g.air_at + g.duration_ms * interval '1 millisecond' > now() - make_interval(secs => ${QUEUE_IDLE_SECONDS})))
           OR (mode = 'playlist' AND paused_at < now() - make_interval(mins => ${MAX_PAUSE_MINUTES})))
      RETURNING id, media_id`, [churchId, STALE_SECONDS]);
  for (const s of r.rows) await tx.query("UPDATE media_items SET status = 'draft', updated_at = now() WHERE id = $1", [s.media_id]);
  await purgeEndedAudio(tx);
  await purgePlayedTracks(tx);
}

/** En-tête de trame d'un segment MPEG-1 couche III → un segment muet du même format (débit minimal, corps à zéro). */
export function silentMp3(sample: Buffer, ms = SILENCE_MS): { data: Buffer; ms: number } | null {
  if (sample.length < 4 || sample[0] !== 0xff || (sample[1]! & 0xfe) !== 0xfa) return null;
  const sr = [44100, 48000, 32000][(sample[2]! >> 2) & 3];
  if (!sr) return null;
  const frame = Buffer.alloc(Math.floor((144 * 32000) / sr));
  frame[0] = 0xff; frame[1] = 0xfb; frame[2] = (1 << 4) | (sample[2]! & 0x0c); frame[3] = sample[3]!;
  const n = Math.max(1, Math.round((ms * sr) / 1000 / 1152));
  return { data: Buffer.concat(Array.from({ length: n }, () => frame)), ms: Math.round((n * 1152 * 1000) / sr) };
}

/**
 * Pause : tant qu'elle dure, des segments muets sont insérés juste à temps devant la suite, qui recule d'autant. Les lecteurs des auditeurs
 * reçoivent ainsi un flux continu (sinon ils croient à une panne, se reconnectent et rejouent la dernière minute).
 */
async function topUpSilence(tx: Tx, churchId: string) {
  const paused = (await tx.query("SELECT id FROM live_audio_sessions WHERE church_id = $1 AND status = 'live' AND mode = 'playlist' AND paused_at IS NOT NULL", [churchId])).rows;
  for (const { id } of paused) {
    const s = (await tx.query("SELECT paused_at::text AS paused FROM live_audio_sessions WHERE id = $1 AND status = 'live' AND paused_at IS NOT NULL FOR UPDATE", [id])).rows[0];
    if (!s) continue;
    const cut = (await tx.query("SELECT seq, item_id, pos_ms FROM live_audio_segments WHERE session_id = $1 AND NOT silence AND air_at > $2::timestamptz ORDER BY seq LIMIT 1", [id, s.paused])).rows[0];
    const prev = (await tx.query(
      `SELECT seq, start_ms + duration_ms AS end_ms, data, item_id, track_id, pos_ms, duration_ms, silence,
              (air_at + duration_ms * interval '1 millisecond')::text AS end_air,
              extract(epoch FROM now() - (air_at + duration_ms * interval '1 millisecond'))::float8 AS late
         FROM live_audio_segments WHERE session_id = $1 AND seq < $2 ORDER BY seq DESC LIMIT 1`, [id, cut ? Number(cut.seq) : 2147483647])).rows[0];
    if (!prev || Number(prev.late) < -SILENCE_RUNWAY_SECONDS) continue;
    const quiet = silentMp3(prev.data as Buffer);
    if (!quiet) continue;
    const skip = Math.max(0, Number(prev.late) - 10);                                   // temps mort que personne n'a écouté
    const count = Math.ceil(((Number(prev.late) - skip + SILENCE_RUNWAY_SECONDS) * 1000) / quiet.ms) || 1;
    const pos = cut && cut.item_id === prev.item_id ? cut.pos_ms : prev.silence || prev.pos_ms === null ? prev.pos_ms : Number(prev.pos_ms) + Number(prev.duration_ms);
    const air = (await tx.query("SELECT ($1::timestamptz + make_interval(secs => $2))::text AS t", [prev.end_air, skip])).rows[0].t as string;
    const total = count * quiet.ms;
    if (cut) {
      await tx.query("UPDATE live_audio_segments SET seq = seq + 1000000000 WHERE session_id = $1 AND seq >= $2", [id, cut.seq]);
      await tx.query(
        `UPDATE live_audio_segments SET seq = seq - 1000000000 + $2, start_ms = start_ms + $3,
                air_at = air_at + make_interval(secs => $4) + $3 * interval '1 millisecond' WHERE session_id = $1 AND seq >= 1000000000`, [id, count, total, skip]);
    }
    for (let i = 0; i < count; i++) await tx.query(
      `INSERT INTO live_audio_segments(church_id,session_id,seq,start_ms,duration_ms,data,discontinuity,air_at,track_title,pos_ms,splice,silence,item_id,track_id)
       VALUES ($1,$2,$3,$4,$5,$6,false,$7::timestamptz + $8 * interval '1 millisecond','',$9,true,true,$10,$11)`,
      [churchId, id, Number(prev.seq) + 1 + i, Number(prev.end_ms) + i * quiet.ms, quiet.ms, quiet.data, air, i * quiet.ms, pos, prev.item_id, prev.track_id]);
  }
}

export async function currentLiveAudio(actor: SessionInfo): Promise<LiveAudioState> {
  requirePermission(actor, "media.write");
  return withChurch(actor.churchId, async (tx) => {
    await endStale(tx, actor.churchId);
    const r = (await tx.query(
      `SELECT s.id, s.media_id AS "mediaId", s.mode, s.started_at AS "startedAt", s.last_segment_at AS "lastSegmentAt", s.loop_mode AS "loopMode", s.paused_at AS "pausedAt", now() AS "now", (SELECT max(seq) FROM live_audio_segments g WHERE g.session_id = s.id)::int AS "lastSeq",
            COALESCE((SELECT max(start_ms + duration_ms) FROM live_audio_segments g WHERE g.session_id = s.id), 0)::float8 AS "endMs"
         FROM live_audio_sessions s WHERE s.status = 'live'`)).rows[0];
    if (!r) return null;
    if (r.mode === "playlist") r.queue = await queueOf(tx, r.id);
    return r;
  });
}

/** File d'attente : un élément par morceau (début signalé par `discontinuity`), avec ses heures de passage à l'antenne. */
async function queueOf(tx: Tx, sessionId: string): Promise<QueueTrack[]> {
  const rows = (await tx.query(
    `SELECT seq, item_id, track_title, air_at, discontinuity, loop_src, start_ms, duration_ms, pos_ms, silence,
            air_at + duration_ms * interval '1 millisecond' AS end_at, now() AS db_now
       FROM live_audio_segments WHERE session_id = $1 AND air_at IS NOT NULL ORDER BY seq`, [sessionId])).rows;
  const out: QueueTrack[] = [], tl: TimelineRow[][] = [];
  let base = 0;
  for (const g of rows) {
    if (g.discontinuity || !out.length) {
      out.push({ itemId: g.item_id, seq: Number(g.seq), title: g.track_title || "Morceau", airAt: new Date(g.air_at).toISOString(), endsAt: new Date(g.end_at).toISOString(), state: "queued", ...(g.loop_src !== null ? { copy: true } : {}) });
      tl.push([]); base = Number(g.start_ms);
    } else out[out.length - 1]!.endsAt = new Date(g.end_at).toISOString();
    // Un segment muet ne fait pas avancer la position (durée nulle dans la ligne du temps).
    tl[tl.length - 1]!.push({ a: new Date(g.air_at).getTime(), p: g.pos_ms !== null ? Number(g.pos_ms) : Number(g.start_ms) - base, d: g.silence ? 0 : Number(g.duration_ms) });
  }
  const now = rows[0] ? new Date(rows[0].db_now).getTime() : Date.now();
  out.forEach((t, i) => {
    t.state = new Date(t.endsAt).getTime() <= now ? "done" : new Date(t.airAt).getTime() <= now ? "playing" : "queued";
    if (t.state === "playing") { t.timeline = tl[i]!; t.totalMs = Math.max(...tl[i]!.map((r) => r.p + r.d)); }
  });
  return out;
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

/** Envoi d'un morceau de la file : identifiant choisi par le navigateur, rang du segment et nombre total. Les numéros sont attribués par le serveur. */
export type TrackUpload = { id: string; index: number; count: number };

export async function addSegment(actor: SessionInfo, sessionId: string, seq: number, durationMs: number, bytes: Buffer, discontinuity = false, trackTitle = "", upload?: TrackUpload) {
  requirePermission(actor, "media.write");
  if (!z.string().uuid().safeParse(sessionId).success || !Number.isSafeInteger(seq) || seq < 0 || !Number.isFinite(durationMs) || durationMs < 100 || durationMs > 15000) throw bad("Segment invalide.");
  if (upload && (!z.string().uuid().safeParse(upload.id).success || !Number.isSafeInteger(upload.index) || !Number.isSafeInteger(upload.count) || upload.index < 0 || upload.index >= upload.count || upload.count > MAX_PLAYLIST_SEGMENTS)) throw bad("Segment invalide.");
  if (bytes.length > MAX_SEGMENT_BYTES) throw new AuthError(400, "Segment trop gros.");
  if (!looksLikeMp3(bytes)) throw bad("Segment audio invalide (MP3 attendu).");
  let started: string | null = null;                                                             // titre, quand ce segment met la radio à l'antenne
  const result = await withChurch(actor.churchId, async (tx) => {
    const s = (await tx.query("SELECT id, mode, paused_at FROM live_audio_sessions WHERE id = $1 AND status = 'live' FOR UPDATE", [sessionId])).rows[0];
    if (!s) throw new AuthError(404, "Aucune diffusion en cours.");
    const playlist = s.mode === "playlist";
    if (!playlist && (durationMs < 1000 || upload)) throw bad("Segment invalide.");
    const last = (await tx.query("SELECT seq, start_ms + duration_ms AS end_ms, item_id, track_id, track_len, pos_ms + duration_ms AS end_pos FROM live_audio_segments WHERE session_id = $1 ORDER BY seq DESC LIMIT 1", [sessionId])).rows[0];
    if (!upload) {
      if (last && seq <= Number(last.seq)) return { seq, duplicate: true };                    // renvoi après une coupure réseau : idempotent
      if (last ? seq !== Number(last.seq) + 1 : seq !== 0) throw new AuthError(409, "Segment hors séquence.");
    } else {
      seq = last ? Number(last.seq) + 1 : 0;
      const dup = (await tx.query(
        `SELECT 1 FROM live_audio_segments WHERE session_id = $1 AND item_id = $2 AND upload_idx = $3
         UNION ALL SELECT 1 FROM live_audio_parked WHERE session_id = $1 AND track_id = $2 AND upload_idx = $3`, [sessionId, upload.id, upload.index])).rows[0];
      if (dup) return { seq, duplicate: true };
    }
    // Morceau : un nouveau (premier segment) ou la suite du sien, même si la file a bougé entre-temps (coupure, répétition, pause).
    const trackStart = playlist && (upload ? upload.index === 0 : discontinuity || !last);
    const item: string | null = !playlist ? null : upload ? upload.id : trackStart ? randomUUID() : last.item_id;
    const own = upload && !trackStart
      ? (await tx.query("SELECT seq, start_ms + duration_ms AS end_ms, pos_ms + duration_ms AS end_pos, track_id, (SELECT bool_or(h.skipped) FROM live_audio_segments h WHERE h.session_id = $1 AND h.item_id = $2) AS skipped FROM live_audio_segments WHERE session_id = $1 AND item_id = $2 AND NOT silence ORDER BY pos_ms DESC, seq DESC LIMIT 1", [sessionId, item])).rows[0]
      : null;
    if (upload && !trackStart && !own) throw new AuthError(409, "Ce morceau a été retiré de la file.");
    const trackId: string | null = !playlist ? null : own ? own.track_id : trackStart ? item : last.track_id;
    const pos = !playlist ? null : trackStart ? 0 : Number((own ?? last).end_pos ?? 0);
    if (playlist) {
      const tot = (await tx.query("SELECT count(*)::int AS n, COALESCE(sum(octet_length(data)),0)::bigint AS b FROM live_audio_segments WHERE session_id = $1 AND loop_src IS NULL AND NOT splice", [sessionId])).rows[0];
      if (trackStart) {
        const tracks = (await tx.query("SELECT count(*)::int AS n FROM live_audio_segments WHERE session_id = $1 AND discontinuity AND loop_src IS NULL", [sessionId])).rows[0].n;
        if (tracks >= MAX_PLAYLIST_TRACKS) throw new AuthError(400, `Dix morceaux au maximum par diffusion.`);
      }
      if (tot.n >= MAX_PLAYLIST_SEGMENTS || Number(tot.b) + bytes.length > MAX_PLAYLIST_BYTES) throw new AuthError(400, "Liste trop longue (60 Mo maximum).");
    }
    const row = { duration_ms: Math.round(durationMs), data: bytes, pos: pos!, uploadIdx: upload?.index ?? null, len: upload?.count ?? null };
    if (own?.skipped) {                                                                        // morceau sauté pendant son envoi : la suite ne passe pas à l'antenne
      await park(tx, actor.churchId, sessionId, trackId!, row);
    } else if (own) {                                                                          // à la suite de son morceau, même s'il n'est plus le dernier
      const at = Number((await tx.query("SELECT max(seq) AS m FROM live_audio_segments WHERE session_id = $1 AND item_id = $2", [sessionId, item])).rows[0].m) + 1;
      await insertRows(tx, actor.churchId, sessionId, at, [row], { item: item!, track: trackId!, splice: false, loopSrc: null });
    } else {
      // File d'attente : un morceau passe à l'antenne à la fin du précédent (ou tout de suite, antidaté, si la radio était vide) ; ses segments se suivent sans trou.
      const air = !playlist ? null : trackStart
        ? (await tx.query("SELECT GREATEST(COALESCE((SELECT air_at + duration_ms * interval '1 millisecond' FROM live_audio_segments WHERE session_id = $1 AND seq = $2), 'epoch'::timestamptz), now() - make_interval(secs => $3)) AS t", [sessionId, last ? Number(last.seq) : -1, s.paused_at ? 0 : QUEUE_BACKDATE_SECONDS])).rows[0].t
        : (await tx.query("SELECT air_at + duration_ms * interval '1 millisecond' AS t FROM live_audio_segments WHERE session_id = $1 AND seq = $2", [sessionId, Number(last.seq)])).rows[0].t;
      await tx.query("INSERT INTO live_audio_segments(church_id,session_id,seq,start_ms,duration_ms,data,discontinuity,air_at,track_title,item_id,track_id,pos_ms,upload_idx,track_len) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)",
        [actor.churchId, sessionId, seq, last ? Number(last.end_ms) : 0, row.duration_ms, bytes, trackStart, air, trackStart ? trackTitle.trim().slice(0, 200) : "", item, trackId, pos, row.uploadIdx, row.len]);
    }
    if (playlist && !last) await tx.query("UPDATE media_items SET status = 'published', published_at = now(), updated_at = now() WHERE id = (SELECT media_id FROM live_audio_sessions WHERE id = $1)", [sessionId]);
    if (!playlist) await tx.query("DELETE FROM live_audio_segments WHERE session_id = $1 AND seq < $2", [sessionId, seq - KEEP_SEGMENTS]);
    await tx.query("UPDATE live_audio_sessions SET last_segment_at = now() WHERE id = $1", [sessionId]);
    if (!playlist && seq === MIN_START_SEGMENTS - 1) await tx.query("UPDATE media_items SET status = 'published', published_at = now(), updated_at = now() WHERE id = (SELECT media_id FROM live_audio_sessions WHERE id = $1)", [sessionId]);
    if (!last) started = (await tx.query("SELECT m.title FROM live_audio_sessions s JOIN media_items m ON m.id = s.media_id WHERE s.id = $1", [sessionId])).rows[0]?.title ?? null;
    return { seq, duplicate: false };
  });
  if (started) await radioStarted(actor.churchId, sessionId, started);
  return result;
}

type Row = { duration_ms: number; data: Buffer; pos: number; uploadIdx?: number | null; len?: number | null };
const uuid = z.string().uuid();

/** Verrouille la radio en cours (mode file) ; lève 404 sinon. */
async function lockRadio(tx: Tx, sessionId: string) {
  const s = (await tx.query("SELECT id, loop_mode, paused_at FROM live_audio_sessions WHERE id = $1 AND status = 'live' AND mode = 'playlist' FOR UPDATE", [sessionId])).rows[0];
  if (!s) throw new AuthError(404, "Aucune radio en cours.");
  return s as { id: string; loop_mode: LoopMode; paused_at: Date | null };
}

/** Passages en attente (têtes de morceau pas encore à l'antenne, pause comprise), dans l'ordre. */
async function queuedItems(tx: Tx, sessionId: string, originalsOnly: boolean) {
  return (await tx.query(
    `SELECT seq, item_id FROM live_audio_segments WHERE session_id = $1 AND discontinuity ${originalsOnly ? "AND loop_src IS NULL" : ""}
        AND (air_at > now() + make_interval(secs => $2) OR air_at > COALESCE((SELECT paused_at FROM live_audio_sessions WHERE id = $1), 'infinity'::timestamptz))
      ORDER BY seq`, [sessionId, REMOVE_MARGIN_SECONDS])).rows as { seq: string; item_id: string }[];
}

const park = (tx: Tx, churchId: string, sessionId: string, trackId: string, r: Row) =>
  tx.query("INSERT INTO live_audio_parked(church_id,session_id,track_id,pos_ms,duration_ms,data,upload_idx) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING",
    [churchId, sessionId, trackId, r.pos, r.duration_ms, r.data, r.uploadIdx ?? null]);

/**
 * Supprime les segments fromSeq..toSeq (jamais annoncés aux auditeurs) et recolle ce qui suit : numéros, horodatage, passage à l'antenne.
 * Deux temps pour éviter les collisions de clé. Renvoie le nombre de segments supprimés.
 */
async function dropRange(tx: Tx, sessionId: string, fromSeq: number, toSeq: number): Promise<number> {
  const del = (await tx.query("DELETE FROM live_audio_segments WHERE session_id = $1 AND seq BETWEEN $2 AND $3 RETURNING duration_ms", [sessionId, fromSeq, toSeq])).rows;
  const n = del.length, ms = del.reduce((a, r) => a + Number(r.duration_ms), 0);
  if (n && (await tx.query("SELECT 1 FROM live_audio_segments WHERE session_id = $1 AND seq > $2 LIMIT 1", [sessionId, toSeq])).rows[0]) {
    await tx.query("UPDATE live_audio_segments SET seq = seq + 1000000000 WHERE session_id = $1 AND seq > $2", [sessionId, toSeq]);
    await tx.query(`UPDATE live_audio_segments SET seq = seq - 1000000000 - $2, start_ms = start_ms - $3, air_at = air_at - $3 * interval '1 millisecond' WHERE session_id = $1 AND seq >= 1000000000`, [sessionId, n, ms]);
  }
  return n;
}

/** Comme dropRange, mais le son est mis de côté : on pourra le relire (retour en arrière, répétition). */
async function cut(tx: Tx, churchId: string, sessionId: string, fromSeq: number, toSeq: number): Promise<number> {
  await tx.query(
    `INSERT INTO live_audio_parked(church_id,session_id,track_id,pos_ms,duration_ms,data,upload_idx)
     SELECT church_id, session_id, track_id, pos_ms, duration_ms, data, upload_idx FROM live_audio_segments
      WHERE session_id = $1 AND seq BETWEEN $2 AND $3 AND church_id = $4 AND NOT silence AND track_id IS NOT NULL AND pos_ms IS NOT NULL ON CONFLICT DO NOTHING`, [sessionId, fromSeq, toSeq, churchId]);
  return dropRange(tx, sessionId, fromSeq, toSeq);
}

/** Insère des segments à la place `atSeq`, juste après le segment atSeq-1 (ou le dernier avant) ; ce qui suit est décalé d'autant (en deux temps). */
async function insertRows(tx: Tx, churchId: string, sessionId: string, atSeq: number, rows: Row[], o: { item: string; track: string; splice: boolean; loopSrc: number | null }) {
  const n = rows.length, ms = rows.reduce((a, r) => a + Number(r.duration_ms), 0);
  const prev = (await tx.query("SELECT start_ms + duration_ms AS end_ms, (air_at + duration_ms * interval '1 millisecond')::text AS end_air FROM live_audio_segments WHERE session_id = $1 AND seq < $2 ORDER BY seq DESC LIMIT 1", [sessionId, atSeq])).rows[0];
  if (!prev) throw new AuthError(409, "Le morceau a changé, réessayez.");
  if ((await tx.query("SELECT 1 FROM live_audio_segments WHERE session_id = $1 AND seq >= $2 LIMIT 1", [sessionId, atSeq])).rows[0]) {
    await tx.query("UPDATE live_audio_segments SET seq = seq + 1000000000 WHERE session_id = $1 AND seq >= $2", [sessionId, atSeq]);
    await tx.query(`UPDATE live_audio_segments SET seq = seq - 1000000000 + $2, start_ms = start_ms + $3, air_at = air_at + $3 * interval '1 millisecond' WHERE session_id = $1 AND seq >= 1000000000`, [sessionId, n, ms]);
  }
  let cum = 0;
  for (const [i, r] of rows.entries()) {
    await tx.query(
      `INSERT INTO live_audio_segments(church_id,session_id,seq,start_ms,duration_ms,data,discontinuity,air_at,track_title,pos_ms,splice,item_id,track_id,loop_src,upload_idx,track_len)
       VALUES ($1,$2,$3,$4,$5,$6,false,$7::timestamptz + $8 * interval '1 millisecond','',$9,$10,$11,$12,$13,$14,$15)`,
      [churchId, sessionId, atSeq + i, Number(prev.end_ms) + cum, r.duration_ms, r.data, prev.end_air, cum, r.pos, o.splice, o.item, o.track, o.loopSrc, r.uploadIdx ?? null, r.len ?? null]);
    cum += Number(r.duration_ms);
  }
}

/** Tout le son disponible d'un morceau (file + mis de côté), un exemplaire par position, dans l'ordre. Sans les données si withData est faux. */
async function trackAudio(tx: Tx, sessionId: string, trackId: string, withData: boolean) {
  const cols = `pos_ms, duration_ms${withData ? ", data" : ""}`;
  return (await tx.query(
    `SELECT DISTINCT ON (pos_ms) ${cols} FROM (
        SELECT ${cols} FROM live_audio_segments WHERE session_id = $1 AND track_id = $2 AND NOT silence AND pos_ms IS NOT NULL
        UNION ALL SELECT ${cols} FROM live_audio_parked WHERE session_id = $1 AND track_id = $2) x
      ORDER BY pos_ms`, [sessionId, trackId])).rows.map((r) => ({ pos: Number(r.pos_ms), duration_ms: Number(r.duration_ms), data: r.data as Buffer }));
}

/** Retire de la file les copies de répétition pas encore à l'antenne (elles seront refaites par la boucle si elle est active). */
async function dropFutureCopies(tx: Tx, sessionId: string, trackId?: string) {
  const copies = (await queuedItems(tx, sessionId, false));
  for (const c of copies.reverse()) {                                                   // de la dernière à la première : les numéros des précédentes ne bougent pas
    const r = (await tx.query("SELECT min(seq) AS f, max(seq) AS l, bool_and(loop_src IS NOT NULL) AS copy, max(track_id::text) AS track FROM live_audio_segments WHERE session_id = $1 AND item_id = $2", [sessionId, c.item_id])).rows[0];
    if (r.copy && (!trackId || r.track === trackId)) await dropRange(tx, sessionId, Number(r.f), Number(r.l));
  }
}

/**
 * Retire de la file un passage (désigné par son identifiant, stable même quand les numéros bougent). Retirer un morceau d'origine retire
 * aussi ses répétitions à venir. `abort` (envoi annulé) : retire aussi un morceau déjà commencé — ce qui a été annoncé reste, le reste est effacé.
 */
export async function removeQueuedTrack(actor: SessionInfo, sessionId: string, itemId: string, abort = false) {
  requirePermission(actor, "media.write");
  if (!uuid.safeParse(sessionId).success || !uuid.safeParse(itemId).success) throw bad("Morceau invalide.");
  return withChurch(actor.churchId, async (tx) => {
    await lockRadio(tx, sessionId);
    const t = (await tx.query("SELECT track_id, loop_src FROM live_audio_segments WHERE session_id = $1 AND item_id = $2 AND discontinuity", [sessionId, itemId])).rows[0];
    if (!t) throw new AuthError(404, "Morceau introuvable.");
    const queued = (await queuedItems(tx, sessionId, false)).some((q) => q.item_id === itemId);
    if (!queued && !abort) throw new AuthError(409, "Ce morceau est déjà à l'antenne (ou sur le point de l'être).");
    if (t.loop_src === null) await dropFutureCopies(tx, sessionId, t.track_id);
    const r = (await tx.query("SELECT min(seq) AS f, max(seq) AS l FROM live_audio_segments WHERE session_id = $1 AND item_id = $2 AND air_at > now()", [sessionId, itemId])).rows[0];
    const removed = r.f === null ? 0 : await dropRange(tx, sessionId, Number(r.f), Number(r.l));
    if (t.loop_src === null) {
      await tx.query("DELETE FROM live_audio_parked WHERE session_id = $1 AND track_id = $2", [sessionId, t.track_id]);
      if (abort) await tx.query("UPDATE live_audio_segments SET skipped = true, track_len = 2147483647 WHERE session_id = $1 AND item_id = $2", [sessionId, itemId]);   // jamais répété
    }
    await recycleLoops(tx, actor.churchId, true);
    await audit(tx, actor, "live_audio.remove_track", sessionId);
    return { removed };
  });
}

/** Morceau à l'antenne : ses numéros, et ce qui n'a pas encore été annoncé aux auditeurs. */
async function onAir(tx: Tx, sessionId: string) {
  const head = (await tx.query("SELECT seq, item_id, track_id FROM live_audio_segments WHERE session_id = $1 AND discontinuity AND air_at <= now() ORDER BY seq DESC LIMIT 1", [sessionId])).rows[0];
  if (!head) throw new AuthError(409, "Aucun morceau n'est à l'antenne.");
  const next = (await tx.query("SELECT min(seq) AS n FROM live_audio_segments WHERE session_id = $1 AND seq > $2 AND discontinuity", [sessionId, head.seq])).rows[0].n;
  const rows = (await tx.query(
    "SELECT seq, pos_ms, silence, air_at > now() + make_interval(secs => $4) AS unannounced FROM live_audio_segments WHERE session_id = $1 AND seq >= $2 AND seq < $3 ORDER BY seq",
    [sessionId, head.seq, next === null ? 2147483647 : next, SKIP_MARGIN_SECONDS])).rows.map((r) => ({ seq: Number(r.seq), pos: Number(r.pos_ms), silence: !!r.silence, un: !!r.unannounced }));
  return { item: head.item_id as string, track: head.track_id as string, next: next === null ? null : Number(next), U: rows.filter((r) => r.un), lastSeq: rows[rows.length - 1]!.seq };
}

/** Change le morceau à l'antenne : en pause, la lecture reprend d'abord (comme un lecteur audio). */
async function skipOnAir(tx: Tx, churchId: string, sessionId: string) {
  const a = await onAir(tx, sessionId);
  if (a.next === null) throw new AuthError(409, "Il n'y a pas de morceau suivant. Ajoutez-en un, ou activez la répétition.");
  const dropped = a.U.length ? await cut(tx, churchId, sessionId, a.U[0]!.seq, a.U[a.U.length - 1]!.seq) : 0;
  await tx.query("UPDATE live_audio_segments SET skipped = true WHERE session_id = $1 AND item_id = $2", [sessionId, a.item]);
  return dropped;
}

/**
 * Curseur de position : se placer à `positionMs` dans le morceau à l'antenne. Seul ce qui n'a jamais été annoncé aux auditeurs peut changer
 * (ils entendent le saut après leur petite réserve). Avancer met des segments de côté ; reculer les remet à la suite.
 */
export async function seekTrack(actor: SessionInfo, sessionId: string, raw: unknown) {
  requirePermission(actor, "media.write");
  const p = z.object({ positionMs: z.number().int().min(0).max(24 * 3600_000) }).strict().safeParse(raw);
  if (!uuid.safeParse(sessionId).success || !p.success) throw bad("Position invalide.");
  const target = p.data.positionMs;
  return withChurch(actor.churchId, async (tx) => {
    const s = await lockRadio(tx, sessionId);
    if (s.paused_at) await resumeLocked(tx, actor.churchId, sessionId);
    await recycleLoops(tx, actor.churchId, true);
    const a = await onAir(tx, sessionId);
    const lib = await trackAudio(tx, sessionId, a.track, false);
    const start = lib.find((r) => r.pos + r.duration_ms > target);
    if (!start) {                                                                       // au-delà de la fin : comme « suivant »
      await skipOnAir(tx, actor.churchId, sessionId);
      await audit(tx, actor, "live_audio.seek", sessionId);
      return { seeked: true, mode: "end" };
    }
    const tail = lib.filter((r) => r.pos >= start.pos);
    const real = a.U.filter((r) => !r.silence);
    const k = real.findIndex((r) => r.pos === start.pos);
    const forward = k >= 0 && real.length - k === tail.length && tail.every((r, i) => r.pos === real[k + i]!.pos);
    if (forward) {                                                                      // avancer : on met de côté le début de ce qui n'a pas été annoncé
      if (real[k]!.seq > a.U[0]!.seq) await cut(tx, actor.churchId, sessionId, a.U[0]!.seq, real[k]!.seq - 1);
    } else {                                                                            // reculer (ou se replacer) : on remet à la suite les segments voulus
      const data = new Map((await trackAudio(tx, sessionId, a.track, true)).map((r) => [r.pos, r]));
      const rows = tail.map((r) => data.get(r.pos)!);
      let at = a.lastSeq + 1;
      if (a.U.length) { at = a.U[0]!.seq; await cut(tx, actor.churchId, sessionId, at, a.lastSeq); }
      const loopSrc = (await tx.query("SELECT loop_src FROM live_audio_segments WHERE session_id = $1 AND item_id = $2 AND discontinuity", [sessionId, a.item])).rows[0].loop_src;
      await insertRows(tx, actor.churchId, sessionId, at, rows, { item: a.item, track: a.track, splice: true, loopSrc: loopSrc === null ? null : Number(loopSrc) });
    }
    await audit(tx, actor, "live_audio.seek", sessionId);
    return { seeked: true, mode: forward ? "forward" : "rewrite" };
  });
}

/** Change l'ordre des morceaux d'origine en attente. `order` = identifiants des passages en attente, dans le nouvel ordre. */
export async function reorderQueue(actor: SessionInfo, sessionId: string, raw: unknown) {
  requirePermission(actor, "media.write");
  const p = z.object({ order: z.array(uuid).min(2).max(MAX_PLAYLIST_TRACKS) }).strict().safeParse(raw);
  if (!uuid.safeParse(sessionId).success || !p.success) throw bad("Ordre invalide.");
  const order = p.data.order;
  const changed = () => new AuthError(409, "La file a changé : rechargez la page et recommencez.");
  return withChurch(actor.churchId, async (tx) => {
    await lockRadio(tx, sessionId);
    const before = (await queuedItems(tx, sessionId, true)).map((r) => r.item_id);
    if (before.length !== order.length || new Set(order).size !== order.length || !order.every((x) => before.includes(x))) throw changed();
    if (order.every((x, i) => x === before[i])) return { moved: false };
    await dropFutureCopies(tx, sessionId);                                              // refaites ensuite par la boucle, dans le nouvel ordre
    const L = await queuedItems(tx, sessionId, true);
    if (L.length !== before.length) throw changed();
    const F = Number(L[0]!.seq);
    const rows = (await tx.query("SELECT seq, start_ms, duration_ms, discontinuity, item_id, air_at::text AS air FROM live_audio_segments WHERE session_id = $1 AND seq >= $2 ORDER BY seq", [sessionId, F])).rows;
    const groups = new Map<string, { first: number; last: number; start: number; air: string; ms: number; n: number }>();
    let g: { first: number; last: number; start: number; air: string; ms: number; n: number } | undefined;
    for (const r of rows) {
      if (r.discontinuity) { g = { first: Number(r.seq), last: Number(r.seq), start: Number(r.start_ms), air: r.air, ms: 0, n: 0 }; groups.set(r.item_id, g); }
      if (!g) throw changed();
      g.last = Number(r.seq); g.ms += Number(r.duration_ms); g.n++;
    }
    if (groups.size !== L.length || !order.every((x) => groups.has(x))) throw changed();
    const head = groups.get(before[0]!)!;
    await tx.query("UPDATE live_audio_segments SET seq = seq + 1000000000 WHERE session_id = $1 AND seq >= $2", [sessionId, F]);
    let seqCur = F, msCur = 0;
    for (const id of order) {
      const x = groups.get(id)!;
      await tx.query(
        `UPDATE live_audio_segments SET seq = seq - 1000000000 - $2 + $3, start_ms = start_ms - $4 + $5,
                air_at = air_at - $6::timestamptz + ($7::timestamptz + $8 * interval '1 millisecond')
          WHERE session_id = $1 AND seq BETWEEN $9 AND $10`,
        [sessionId, x.first, seqCur, x.start, head.start + msCur, x.air, head.air, msCur, x.first + 1000000000, x.last + 1000000000]);
      seqCur += x.n; msCur += x.ms;
    }
    await recycleLoops(tx, actor.churchId, true);
    await audit(tx, actor, "live_audio.reorder", sessionId);
    return { moved: true };
  });
}

/** Pause : la suite de la file attend ; les auditeurs reçoivent du silence (voir topUpSilence). */
export async function pauseRadio(actor: SessionInfo, sessionId: string) {
  requirePermission(actor, "media.write");
  if (!uuid.safeParse(sessionId).success) throw bad("Diffusion invalide.");
  return withChurch(actor.churchId, async (tx) => {
    const s = (await tx.query("UPDATE live_audio_sessions SET paused_at = now() WHERE id = $1 AND status = 'live' AND mode = 'playlist' AND paused_at IS NULL RETURNING id", [sessionId])).rows[0];
    if (!s) throw new AuthError(409, "La radio n'est pas à l'antenne, ou elle est déjà en pause.");
    await topUpSilence(tx, actor.churchId);
    await audit(tx, actor, "live_audio.pause", sessionId);
    return { paused: true };
  });
}

async function resumeLocked(tx: Tx, churchId: string, sessionId: string) {
  await topUpSilence(tx, churchId);                                                     // si personne n'écoutait, la suite est d'abord replacée dans le futur
  const r = (await tx.query("SELECT min(seq) AS f, max(seq) AS l FROM live_audio_segments WHERE session_id = $1 AND silence AND air_at > now()", [sessionId])).rows[0];
  if (r.f !== null) await dropRange(tx, sessionId, Number(r.f), Number(r.l));           // le silence pas encore annoncé est retiré : reprise immédiate
  await tx.query("UPDATE live_audio_sessions SET paused_at = NULL WHERE id = $1", [sessionId]);
}

export async function resumeRadio(actor: SessionInfo, sessionId: string) {
  requirePermission(actor, "media.write");
  if (!uuid.safeParse(sessionId).success) throw bad("Diffusion invalide.");
  return withChurch(actor.churchId, async (tx) => {
    const s = (await tx.query("SELECT paused_at FROM live_audio_sessions WHERE id = $1 AND status = 'live' AND mode = 'playlist' AND paused_at IS NOT NULL FOR UPDATE", [sessionId])).rows[0];
    if (!s) throw new AuthError(409, "La radio n'est pas en pause.");
    await resumeLocked(tx, actor.churchId, sessionId);
    await audit(tx, actor, "live_audio.resume", sessionId);
    return { paused: false };
  });
}

/** Passe au morceau suivant : la partie pas encore annoncée du morceau est mise de côté ; le suivant enchaîne aussitôt. */
export async function skipTrack(actor: SessionInfo, sessionId: string) {
  requirePermission(actor, "media.write");
  if (!uuid.safeParse(sessionId).success) throw bad("Diffusion invalide.");
  return withChurch(actor.churchId, async (tx) => {
    const s = await lockRadio(tx, sessionId);
    if (s.paused_at) await resumeLocked(tx, actor.churchId, sessionId);
    await recycleLoops(tx, actor.churchId, true);
    const dropped = await skipOnAir(tx, actor.churchId, sessionId);
    await audit(tx, actor, "live_audio.skip", sessionId);
    return { skipped: true, dropped };
  });
}

/** Règle la répétition. En quittant la boucle, les copies pas encore à l'antenne sont retirées de la file. */
export async function setLoopMode(actor: SessionInfo, sessionId: string, raw: unknown) {
  requirePermission(actor, "media.write");
  const p = z.object({ mode: z.enum(["off", "one", "all"]) }).strict().safeParse(raw);
  if (!uuid.safeParse(sessionId).success || !p.success) throw bad("Répétition invalide.");
  return withChurch(actor.churchId, async (tx) => {
    await lockRadio(tx, sessionId);
    await tx.query("UPDATE live_audio_sessions SET loop_mode = $2 WHERE id = $1", [sessionId, p.data.mode]);
    await dropFutureCopies(tx, sessionId);                                              // copies de l'ancien réglage
    await recycleLoops(tx, actor.churchId, true);
    await audit(tx, actor, "live_audio.loop_" + p.data.mode, sessionId);
    return { mode: p.data.mode };
  });
}

/**
 * Boucle : tant qu'une radio est en répétition, le serveur recopie les morceaux à répéter à la suite de la file pour garder LOOP_RUNWAY_SECONDS d'avance.
 * Appelé à chaque lecture de la liste HLS ou de l'état (donc tant que quelqu'un écoute ou que le tableau de bord est ouvert) ; la radio ne s'arrête pas
 * toute seule tant que la boucle est active. Un morceau n'est répété que complet (tous ses segments reçus, ou plus aucun envoi depuis une minute).
 */
export async function recycleLoops(tx: Tx, churchId: string, force = false) {
  const sessions = (await tx.query("SELECT id FROM live_audio_sessions WHERE church_id = $1 AND status = 'live' AND mode = 'playlist' AND loop_mode <> 'off' AND paused_at IS NULL", [churchId])).rows;
  for (const base of sessions) {
    let locked = false;
    for (let round = 0; round < 12; round++) {
      // Verrou seulement quand il y a vraiment du travail : les auditeurs qui lisent la liste ne se bloquent pas entre eux.
      const s = (await tx.query(`SELECT id, loop_mode, last_segment_at FROM live_audio_sessions WHERE id = $1 AND status = 'live' AND loop_mode <> 'off' AND paused_at IS NULL${locked ? " FOR UPDATE" : ""}`, [base.id])).rows[0];
      if (!s) break;
      const st = (await tx.query(
        `SELECT COALESCE(extract(epoch FROM max(air_at + duration_ms * interval '1 millisecond') - now()), -1000)::float8 AS runway,
                COALESCE(max(seq), -1)::int AS last_seq, COALESCE(max(start_ms + duration_ms), 0)::float8 AS end_ms,
                COALESCE(extract(epoch FROM now() - $2::timestamptz), 1000)::float8 AS since_upload
           FROM live_audio_segments WHERE session_id = $1`, [s.id, s.last_segment_at])).rows[0];
      if (st.runway >= LOOP_RUNWAY_SECONDS || st.last_seq < 0) break;
      if (!locked) { locked = true; round--; continue; }                                 // du travail : on prend le verrou puis on revérifie
      if (!force && st.since_upload < 15 && st.runway > 5) break;                       // envoi en cours : on laisse faire
      // Morceaux à répéter : « one » = celui qui est à l'antenne (ou, à défaut, le dernier) ; « all » = tous les morceaux d'origine, dans l'ordre.
      const heads = (await tx.query(
        `SELECT seq, track_id, track_title, air_at <= now() AS aired,
                COALESCE((SELECT max(x.track_len) FROM live_audio_segments x WHERE x.session_id = $1 AND x.track_id = h.track_id), 0) AS len,
                loop_src IS NULL AS original
           FROM live_audio_segments h WHERE session_id = $1 AND discontinuity ORDER BY seq`, [s.id])).rows;
      const list = s.loop_mode === "one" ? [heads.filter((h) => h.aired).pop() ?? heads[heads.length - 1]].filter(Boolean) : heads.filter((h) => h.original);
      let seq = st.last_seq, endMs = st.end_ms;
      let airAt = (await tx.query("SELECT GREATEST((SELECT air_at + duration_ms * interval '1 millisecond' FROM live_audio_segments WHERE session_id = $1 AND seq = $2), now() - make_interval(secs => $3))::text AS t", [s.id, st.last_seq, QUEUE_BACKDATE_SECONDS])).rows[0].t as string;
      let offset = 0, copied = 0;
      for (const h of list) {
        const audio = await trackAudio(tx, s.id, h.track_id, true);
        if (h.len && audio.length < Number(h.len) && st.since_upload < 60) continue;       // envoi pas fini
        const item = randomUUID();
        const title = h.track_title || (await tx.query("SELECT max(track_title) AS t FROM live_audio_segments WHERE session_id = $1 AND track_id = $2", [s.id, h.track_id])).rows[0].t;
        for (const [i, g] of audio.entries()) {
          seq++;
          await tx.query(
            `INSERT INTO live_audio_segments(church_id,session_id,seq,start_ms,duration_ms,data,discontinuity,air_at,track_title,loop_src,item_id,track_id,pos_ms)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8::timestamptz + $9 * interval '1 millisecond',$10,$11,$12,$13,$14)`,
            [churchId, s.id, seq, endMs, g.duration_ms, g.data, i === 0, airAt, offset, i === 0 ? title : "", h.seq, item, h.track_id, g.pos]);
          endMs += g.duration_ms; offset += g.duration_ms; copied++;
        }
      }
      if (!copied) break;
    }
  }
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
    await endStale(tx, churchId);                                              // la radio s'arrête seule quand la file est vide
    const s = (await tx.query("SELECT id, status, mode, disc_dropped FROM live_audio_sessions WHERE stream_key = $1", [key])).rows[0];
    if (!s) return null;
    if (s.mode === "playlist") {
      // Radio en file d'attente : on n'annonce que ce qui est déjà passé à l'antenne (fenêtre glissante, comme une radio en direct).
      const win = (await tx.query("SELECT seq, duration_ms, discontinuity FROM live_audio_segments WHERE session_id = $1 AND air_at <= now() ORDER BY seq DESC LIMIT $2", [s.id, PLAYLIST_SEGMENTS])).rows.reverse();
      if (!win.length) return null;
      const first = Number(win[0]!.seq);
      const dseq = Number(s.disc_dropped) + (await tx.query("SELECT count(*)::int AS n FROM live_audio_segments WHERE session_id = $1 AND seq > 0 AND seq < $2 AND discontinuity", [s.id, first])).rows[0].n;
      const ended = s.status === "ended";
      const out = ["#EXTM3U", "#EXT-X-VERSION:3", `#EXT-X-TARGETDURATION:${Math.max(10, Math.ceil(Math.max(...win.map((x) => Number(x.duration_ms))) / 1000))}`, `#EXT-X-MEDIA-SEQUENCE:${first}`, `#EXT-X-DISCONTINUITY-SEQUENCE:${dseq}`];
      win.forEach((g, k) => { if (g.discontinuity && k > 0) out.push("#EXT-X-DISCONTINUITY"); out.push(`#EXTINF:${(Number(g.duration_ms) / 1000).toFixed(3)},`, `${Number(g.seq)}.mp3`); });
      if (ended) out.push("#EXT-X-ENDLIST");
      return { text: out.join("\n") + "\n", ended };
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
