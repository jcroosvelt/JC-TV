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
export type QueueTrack = { seq: number; title: string; airAt: string; endsAt: string; state: "playing" | "queued" | "done"; copy?: boolean; totalMs?: number; timeline?: TimelineRow[] };
export type LiveAudioState = { id: string; mediaId: string; mode: "live" | "playlist"; startedAt: string; lastSeq: number | null; endMs: number; lastSegmentAt: string | null; loopMode?: LoopMode; pausedAt?: string | null; now?: string; queue?: QueueTrack[] } | null;

/** Efface le son des morceaux de la file terminés depuis PLAYED_GRACE_SECONDS : rien n'est gardé une fois la lecture finie. */
export async function purgePlayedTracks(tx: Tx): Promise<void> {
  await tx.query(
    `WITH del AS (
       DELETE FROM live_audio_segments g USING live_audio_sessions s
        WHERE g.session_id = s.id AND s.mode = 'playlist' AND s.status = 'live'
          AND (s.loop_mode = 'off' OR g.loop_src IS NOT NULL)   -- boucle active : les morceaux d'origine restent, seules les copies passées sont effacées
          AND g.seq < COALESCE((SELECT max(x.seq) FROM live_audio_segments x WHERE x.session_id = s.id AND x.discontinuity AND x.air_at < eff_now(s.id) - make_interval(secs => $1)), 0)
        RETURNING g.session_id, g.seq, g.discontinuity)
     UPDATE live_audio_sessions s SET disc_dropped = s.disc_dropped + c.n
       FROM (SELECT session_id, count(*) FILTER (WHERE discontinuity AND seq > 0)::int AS n FROM del GROUP BY session_id) c
      WHERE s.id = c.session_id AND c.n > 0`, [PLAYED_GRACE_SECONDS]);
}

/** Efface le son des diffusions terminées depuis plus de GRACE_SECONDS : rien n'est conservé une fois la lecture finie. */
export async function purgeEndedAudio(tx: Tx): Promise<number> {
  const r = await tx.query(
    `DELETE FROM live_audio_segments g USING live_audio_sessions s
      WHERE g.session_id = s.id AND s.status = 'ended' AND s.ended_at < now() - make_interval(secs => $1)`, [GRACE_SECONDS]);
  return r.rowCount ?? 0;
}

async function endStale(tx: Tx, churchId: string) {
  await recycleLoops(tx, churchId);
  const r = await tx.query(
    `UPDATE live_audio_sessions SET status = 'ended', ended_at = now()
      WHERE church_id = $1 AND status = 'live' AND (
              (mode = 'live' AND COALESCE(last_segment_at, started_at) < now() - make_interval(secs => $2))
           OR (mode = 'playlist' AND (started_at < now() - make_interval(secs => $2) OR EXISTS (SELECT 1 FROM live_audio_segments a WHERE a.session_id = live_audio_sessions.id))
               AND NOT EXISTS (SELECT 1 FROM live_audio_segments g WHERE g.session_id = live_audio_sessions.id
                                  AND g.air_at + g.duration_ms * interval '1 millisecond' > eff_now(live_audio_sessions.id) - make_interval(secs => ${QUEUE_IDLE_SECONDS})))
           OR (mode = 'playlist' AND paused_at < now() - interval '30 minutes'))   -- pause oubliée : la radio se ferme
      RETURNING id, media_id`, [churchId, STALE_SECONDS]);
  for (const s of r.rows) await tx.query("UPDATE media_items SET status = 'draft', updated_at = now() WHERE id = $1", [s.media_id]);
  await purgeEndedAudio(tx);
  await purgePlayedTracks(tx);
}

export async function currentLiveAudio(actor: SessionInfo): Promise<LiveAudioState> {
  requirePermission(actor, "media.write");
  return withChurch(actor.churchId, async (tx) => {
    await endStale(tx, actor.churchId);
    const r = (await tx.query(
      `SELECT s.id, s.media_id AS "mediaId", s.mode, s.started_at AS "startedAt", s.last_segment_at AS "lastSegmentAt", s.loop_mode AS "loopMode", s.paused_at AS "pausedAt", eff_now(s.id) AS "now", (SELECT max(seq) FROM live_audio_segments g WHERE g.session_id = s.id)::int AS "lastSeq",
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
    `SELECT seq, track_title, air_at, discontinuity, loop_src, start_ms, duration_ms, pos_ms,
            air_at + duration_ms * interval '1 millisecond' AS end_at, eff_now($1) AS db_now
       FROM live_audio_segments WHERE session_id = $1 AND air_at IS NOT NULL ORDER BY seq`, [sessionId])).rows;
  const out: QueueTrack[] = [], tl: TimelineRow[][] = [];
  let base = 0;
  for (const g of rows) {
    if (g.discontinuity || !out.length) {
      out.push({ seq: Number(g.seq), title: g.track_title || "Morceau", airAt: new Date(g.air_at).toISOString(), endsAt: new Date(g.end_at).toISOString(), state: "queued", ...(g.loop_src !== null ? { copy: true } : {}) });
      tl.push([]); base = Number(g.start_ms);
    } else out[out.length - 1]!.endsAt = new Date(g.end_at).toISOString();
    tl[tl.length - 1]!.push({ a: new Date(g.air_at).getTime(), p: g.pos_ms !== null ? Number(g.pos_ms) : Number(g.start_ms) - base, d: Number(g.duration_ms) });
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

export async function addSegment(actor: SessionInfo, sessionId: string, seq: number, durationMs: number, bytes: Buffer, discontinuity = false, trackTitle = "") {
  requirePermission(actor, "media.write");
  if (!z.string().uuid().safeParse(sessionId).success || !Number.isSafeInteger(seq) || seq < 0 || !Number.isFinite(durationMs) || durationMs < 100 || durationMs > 15000) throw bad("Segment invalide.");
  if (bytes.length > MAX_SEGMENT_BYTES) throw new AuthError(400, "Segment trop gros.");
  if (!looksLikeMp3(bytes)) throw bad("Segment audio invalide (MP3 attendu).");
  return withChurch(actor.churchId, async (tx) => {
    const s = (await tx.query("SELECT id, mode FROM live_audio_sessions WHERE id = $1 AND status = 'live' FOR UPDATE", [sessionId])).rows[0];
    if (!s) throw new AuthError(404, "Aucune diffusion en cours.");
    const playlist = s.mode === "playlist";
    if (!playlist && durationMs < 1000) throw bad("Segment invalide.");
    const last = (await tx.query("SELECT seq, start_ms + duration_ms AS end_ms FROM live_audio_segments WHERE session_id = $1 ORDER BY seq DESC LIMIT 1", [sessionId])).rows[0];
    if (last && seq <= Number(last.seq)) return { seq, duplicate: true };                      // renvoi après une coupure réseau : idempotent
    if (last ? seq !== Number(last.seq) + 1 : seq !== 0) throw new AuthError(409, "Segment hors séquence.");
    if (playlist) {
      const tot = (await tx.query("SELECT count(*)::int AS n, COALESCE(sum(octet_length(data)),0)::bigint AS b FROM live_audio_segments WHERE session_id = $1 AND loop_src IS NULL AND NOT splice", [sessionId])).rows[0];
      if (discontinuity) {
        const tracks = (await tx.query("SELECT count(*)::int AS n FROM live_audio_segments WHERE session_id = $1 AND discontinuity AND loop_src IS NULL AND NOT splice", [sessionId])).rows[0].n;
        if (tracks >= MAX_PLAYLIST_TRACKS) throw new AuthError(400, `Dix morceaux au maximum par diffusion.`);
      }
      if (tot.n >= MAX_PLAYLIST_SEGMENTS || Number(tot.b) + bytes.length > MAX_PLAYLIST_BYTES) throw new AuthError(400, "Liste trop longue (60 Mo maximum).");
    }
    const trackStart = playlist && (discontinuity || !last);
    // File d'attente : un morceau passe à l'antenne à la fin du précédent (ou tout de suite, antidaté, si la radio était vide) ; ses segments se suivent sans trou.
    const air = playlist
      ? trackStart
        ? (await tx.query("SELECT GREATEST(COALESCE((SELECT air_at + duration_ms * interval '1 millisecond' FROM live_audio_segments WHERE session_id = $1 AND seq = $2), 'epoch'::timestamptz), eff_now($1) - make_interval(secs => $3)) AS t", [sessionId, last ? Number(last.seq) : -1, QUEUE_BACKDATE_SECONDS])).rows[0].t
        : (await tx.query("SELECT air_at + duration_ms * interval '1 millisecond' AS t FROM live_audio_segments WHERE session_id = $1 AND seq = $2", [sessionId, Number(last.seq)])).rows[0].t
      : null;
    await tx.query("INSERT INTO live_audio_segments(church_id,session_id,seq,start_ms,duration_ms,data,discontinuity,air_at,track_title) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
      [actor.churchId, sessionId, seq, last ? Number(last.end_ms) : 0, Math.round(durationMs), bytes, trackStart, air, trackStart ? trackTitle.trim().slice(0, 200) : ""]);
    if (playlist && !last) await tx.query("UPDATE media_items SET status = 'published', published_at = now(), updated_at = now() WHERE id = (SELECT media_id FROM live_audio_sessions WHERE id = $1)", [sessionId]);
    if (!playlist) await tx.query("DELETE FROM live_audio_segments WHERE session_id = $1 AND seq < $2", [sessionId, seq - KEEP_SEGMENTS]);
    await tx.query("UPDATE live_audio_sessions SET last_segment_at = now() WHERE id = $1", [sessionId]);
    if (!playlist && seq === MIN_START_SEGMENTS - 1) await tx.query("UPDATE media_items SET status = 'published', published_at = now(), updated_at = now() WHERE id = (SELECT media_id FROM live_audio_sessions WHERE id = $1)", [sessionId]);
    return { seq, duplicate: false };
  });
}

/** Retire de la file un morceau qui n'est pas encore à l'antenne (les suivants avancent d'autant). */
export async function removeQueuedTrack(actor: SessionInfo, sessionId: string, trackSeq: number) {
  requirePermission(actor, "media.write");
  if (!z.string().uuid().safeParse(sessionId).success || !Number.isSafeInteger(trackSeq) || trackSeq < 0) throw bad("Morceau invalide.");
  return withChurch(actor.churchId, async (tx) => {
    const s = (await tx.query("SELECT id FROM live_audio_sessions WHERE id = $1 AND status = 'live' AND mode = 'playlist' FOR UPDATE", [sessionId])).rows[0];
    if (!s) throw new AuthError(404, "Aucune radio en cours.");
    const t = (await tx.query(`SELECT seq, air_at > eff_now($1) + make_interval(secs => $3) AS queued FROM live_audio_segments WHERE session_id = $1 AND seq = $2 AND discontinuity`, [sessionId, trackSeq, REMOVE_MARGIN_SECONDS])).rows[0];
    if (!t) throw new AuthError(404, "Morceau introuvable.");
    if (!t.queued) throw new AuthError(409, "Ce morceau est déjà à l'antenne (ou sur le point de l'être).");
    const next = (await tx.query("SELECT min(seq) AS n FROM live_audio_segments WHERE session_id = $1 AND seq > $2 AND discontinuity", [sessionId, trackSeq])).rows[0].n;
    const removed = await dropRange(tx, sessionId, trackSeq, next === null ? 2147483647 : Number(next) - 1);
    await audit(tx, actor, "live_audio.remove_track", sessionId);
    return { removed };
  });
}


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

/** Insère des segments (déjà lus en mémoire) à la place `atSeq`, juste après le segment atSeq-1 ; ce qui suit est décalé d'autant (en deux temps). */
async function insertRows(tx: Tx, churchId: string, sessionId: string, atSeq: number, rows: { duration_ms: number; data: Buffer; pos: number }[]) {
  const n = rows.length, ms = rows.reduce((a, r) => a + Number(r.duration_ms), 0);
  const prev = (await tx.query("SELECT start_ms + duration_ms AS end_ms, (air_at + duration_ms * interval '1 millisecond')::text AS end_air FROM live_audio_segments WHERE session_id = $1 AND seq = $2", [sessionId, atSeq - 1])).rows[0];
  if (!prev) throw new AuthError(409, "Le morceau a changé, réessayez.");
  if ((await tx.query("SELECT 1 FROM live_audio_segments WHERE session_id = $1 AND seq >= $2 LIMIT 1", [sessionId, atSeq])).rows[0]) {
    await tx.query("UPDATE live_audio_segments SET seq = seq + 1000000000 WHERE session_id = $1 AND seq >= $2", [sessionId, atSeq]);
    await tx.query(`UPDATE live_audio_segments SET seq = seq - 1000000000 + $2, start_ms = start_ms + $3, air_at = air_at + $3 * interval '1 millisecond' WHERE session_id = $1 AND seq >= 1000000000`, [sessionId, n, ms]);
  }
  let cum = 0;
  for (const [i, r] of rows.entries()) {
    await tx.query("INSERT INTO live_audio_segments(church_id,session_id,seq,start_ms,duration_ms,data,discontinuity,air_at,track_title,pos_ms,splice) VALUES ($1,$2,$3,$4,$5,$6,false,$7::timestamptz + $8 * interval '1 millisecond','',$9,true)",
      [churchId, sessionId, atSeq + i, Number(prev.end_ms) + cum, r.duration_ms, r.data, prev.end_air, cum, r.pos]);
    cum += Number(r.duration_ms);
  }
}

/** Retire de la file les copies de répétition pas encore à l'antenne (elles seront refaites par la boucle si elle est active). */
async function dropFutureCopies(tx: Tx, sessionId: string) {
  for (;;) {
    const c = (await tx.query(`SELECT min(seq) AS f, max(seq) AS l FROM live_audio_segments WHERE session_id = $1 AND loop_src IS NOT NULL AND air_at > eff_now($1) + make_interval(secs => $2)
                                AND seq >= (SELECT COALESCE(max(seq), 0) FROM live_audio_segments WHERE session_id = $1 AND loop_src IS NOT NULL AND discontinuity AND air_at > eff_now($1) + make_interval(secs => $2))`, [sessionId, REMOVE_MARGIN_SECONDS])).rows[0];
    if (c.f === null) break;
    await dropRange(tx, sessionId, Number(c.f), Number(c.l));
  }
}

/**
 * Curseur de position : se placer à `positionMs` dans le morceau à l'antenne. Seul ce qui n'a jamais été annoncé aux auditeurs peut changer
 * (les auditeurs entendent le saut après leur petite réserve). Avancer coupe des segments ; reculer recopie ceux déjà lus (s'ils sont encore en base :
 * un passage déjà coupé en avançant ne peut plus être rejoué, on se place alors sur le plus proche passage disponible après).
 * Refusé pendant une répétition si le morceau est un original (ses répétitions en dépendent).
 */
export async function seekTrack(actor: SessionInfo, sessionId: string, raw: unknown) {
  requirePermission(actor, "media.write");
  const p = z.object({ positionMs: z.number().int().min(0).max(24 * 3600_000) }).strict().safeParse(raw);
  if (!z.string().uuid().safeParse(sessionId).success || !p.success) throw bad("Position invalide.");
  const target = p.data.positionMs;
  return withChurch(actor.churchId, async (tx) => {
    const s = (await tx.query("SELECT id, loop_mode FROM live_audio_sessions WHERE id = $1 AND status = 'live' AND mode = 'playlist' FOR UPDATE", [sessionId])).rows[0];
    if (!s) throw new AuthError(404, "Aucune radio en cours.");
    const cur = (await tx.query("SELECT max(seq) AS seq FROM live_audio_segments WHERE session_id = $1 AND discontinuity AND air_at <= eff_now($1)", [sessionId])).rows[0].seq;
    if (cur === null) throw new AuthError(409, "Aucun morceau n'est à l'antenne.");
    const nextRow = (await tx.query("SELECT min(seq) AS n FROM live_audio_segments WHERE session_id = $1 AND seq > $2 AND discontinuity", [sessionId, cur])).rows[0].n;
    const next = nextRow === null ? null : Number(nextRow);
    const head = (await tx.query("SELECT loop_src, start_ms FROM live_audio_segments WHERE session_id = $1 AND seq = $2", [sessionId, cur])).rows[0];
    if (s.loop_mode !== "off" && head.loop_src === null) throw new AuthError(409, "Pendant une répétition, le premier passage d'un morceau ne peut pas être avancé ni reculé (ses répétitions en dépendent). Désactivez la répétition, ou attendez le passage suivant.");
    // Position stable : on la fixe une fois pour toutes sur les segments du morceau.
    const last = next === null ? 2147483647 : next - 1;
    await tx.query("UPDATE live_audio_segments SET pos_ms = start_ms - $4 WHERE session_id = $1 AND seq BETWEEN $2 AND $3 AND pos_ms IS NULL", [sessionId, cur, last, Number(head.start_ms)]);
    const rows = (await tx.query(
      `SELECT seq, duration_ms, pos_ms AS pos, air_at > eff_now($1) + make_interval(secs => $4) AS unannounced
         FROM live_audio_segments WHERE session_id = $1 AND seq BETWEEN $2 AND $3 ORDER BY seq`, [sessionId, cur, last, SKIP_MARGIN_SECONDS])).rows
      .map((r) => ({ seq: Number(r.seq), dur: Number(r.duration_ms), pos: Number(r.pos), un: !!r.unannounced }));
    const U = rows.filter((r) => r.un);
    // Segment de départ : celui qui contient la position demandée ; à défaut, le plus proche disponible après.
    const byPos = new Map<number, (typeof rows)[number]>();
    for (const r of rows) { const o = byPos.get(r.pos); if (!o || (r.un && !o.un)) byPos.set(r.pos, r); }       // un seul exemplaire par position, de préférence celui qui n'a pas été annoncé
    const avail = [...byPos.values()].sort((a, b) => a.pos - b.pos);
    const S = avail.find((r) => r.pos + r.dur > target);
    if (!S) {
      // Au-delà de la fin : comme « passer au suivant ».
      if (next === null) throw new AuthError(409, "Fin du morceau : il n'y a pas de morceau suivant.");
      if (U.length) await dropRange(tx, sessionId, U[0]!.seq, next - 1);
      await audit(tx, actor, "live_audio.seek", sessionId);
      return { seeked: true, mode: "end" };
    }
    const T = avail.filter((r) => r.pos >= S.pos);                                                              // ce qui jouera à partir du point de coupure, dans l'ordre du morceau
    const Uk = U.filter((r) => r.seq >= S.seq);
    const pureForward = S.un && Uk.length === T.length && Uk.every((r, i) => r.seq === T[i]!.seq) && !rows.some((r) => !r.un && r.pos >= S.pos);
    if (pureForward) {                                                                                           // avancer : on coupe seulement le début de ce qui n'a pas encore été annoncé
      if (S.seq > U[0]!.seq) await dropRange(tx, sessionId, U[0]!.seq, S.seq - 1);
    } else {                                                                                                    // reculer (ou se replacer) : on relit les segments voulus, on retire le non-annoncé, on les remet à la suite
      const data = new Map((await tx.query("SELECT seq, data FROM live_audio_segments WHERE session_id = $1 AND seq = ANY($2::int[])", [sessionId, T.map((r) => r.seq)])).rows.map((r) => [Number(r.seq), r.data as Buffer]));
      if (data.size !== T.length) throw new AuthError(409, "Le morceau a changé, réessayez.");
      let at: number;
      if (U.length) { at = U[0]!.seq; await dropRange(tx, sessionId, at, last === 2147483647 ? 2147483647 : last); }
      else at = next ?? Number((await tx.query("SELECT max(seq)::int + 1 AS n FROM live_audio_segments WHERE session_id = $1", [sessionId])).rows[0].n);
      await insertRows(tx, actor.churchId, sessionId, at, T.map((r) => ({ duration_ms: r.dur, data: data.get(r.seq)!, pos: r.pos })));
    }
    await audit(tx, actor, "live_audio.seek", sessionId);
    return { seeked: true, mode: pureForward ? "forward" : "rewrite" };
  });
}

/**
 * Change l'ordre des morceaux d'origine en attente. `order` = numéros des morceaux en attente (ceux que la file affiche), dans le nouvel ordre.
 * Les copies de répétition à venir sont retirées puis refaites par la boucle dans le nouvel ordre.
 */
export async function reorderQueue(actor: SessionInfo, sessionId: string, raw: unknown) {
  requirePermission(actor, "media.write");
  const p = z.object({ order: z.array(z.number().int().min(0)).min(2).max(MAX_PLAYLIST_TRACKS) }).strict().safeParse(raw);
  if (!z.string().uuid().safeParse(sessionId).success || !p.success) throw bad("Ordre invalide.");
  const order = p.data.order;
  return withChurch(actor.churchId, async (tx) => {
    if (!(await tx.query("SELECT 1 FROM live_audio_sessions WHERE id = $1 AND status = 'live' AND mode = 'playlist' FOR UPDATE", [sessionId])).rows[0]) throw new AuthError(404, "Aucune radio en cours.");
    const queued = async () => (await tx.query(
      "SELECT seq FROM live_audio_segments WHERE session_id = $1 AND discontinuity AND loop_src IS NULL AND air_at > eff_now($1) + make_interval(secs => $2) ORDER BY seq", [sessionId, REMOVE_MARGIN_SECONDS])).rows.map((r) => Number(r.seq));
    const before = await queued();
    if (before.length !== order.length || new Set(order).size !== order.length || !order.every((x) => before.includes(x))) throw new AuthError(409, "La file a changé : rechargez la page et recommencez.");
    const idx = order.map((x) => before.indexOf(x));
    if (idx.every((v, i) => v === i)) return { moved: false };
    await dropFutureCopies(tx, sessionId);
    const L = await queued();
    if (L.length !== before.length) throw new AuthError(409, "La file a changé : rechargez la page et recommencez.");
    const F = L[0]!;
    const rows = (await tx.query("SELECT seq, start_ms, duration_ms, discontinuity, air_at::text AS air FROM live_audio_segments WHERE session_id = $1 AND seq >= $2 ORDER BY seq", [sessionId, F])).rows;
    const groups: { first: number; last: number; start: number; air: string; ms: number; n: number }[] = [];
    for (const r of rows) {
      if (r.discontinuity) groups.push({ first: Number(r.seq), last: Number(r.seq), start: Number(r.start_ms), air: r.air, ms: 0, n: 0 });
      const g = groups[groups.length - 1]!; g.last = Number(r.seq); g.ms += Number(r.duration_ms); g.n++;
    }
    if (groups.length !== L.length || groups.some((g, i) => g.first !== L[i])) throw new AuthError(409, "La file a changé : rechargez la page et recommencez.");
    const start0 = groups[0]!.start, air0 = groups[0]!.air;
    await tx.query("UPDATE live_audio_segments SET seq = seq + 1000000000 WHERE session_id = $1 AND seq >= $2", [sessionId, F]);
    let seqCur = F, msCur = 0;
    for (const gi of idx) {
      const g = groups[gi]!;
      await tx.query(
        `UPDATE live_audio_segments SET seq = seq - 1000000000 - $2 + $3, start_ms = start_ms - $4 + $5,
                air_at = air_at - $6::timestamptz + ($7::timestamptz + $8 * interval '1 millisecond')
          WHERE session_id = $1 AND seq BETWEEN $9 AND $10`,
        [sessionId, g.first, seqCur, g.start, start0 + msCur, g.air, air0, msCur, g.first + 1000000000, g.last + 1000000000]);
      seqCur += g.n; msCur += g.ms;
    }
    const loop = (await tx.query("SELECT loop_mode FROM live_audio_sessions WHERE id = $1", [sessionId])).rows[0].loop_mode;
    if (loop !== "off") await recycleLoops(tx, actor.churchId, true);
    await audit(tx, actor, "live_audio.reorder", sessionId);
    return { moved: true };
  });
}

/** Pause : l'horloge de la radio est figée. Les auditeurs finissent ce qu'ils ont en réserve (quelques secondes) puis attendent la reprise. */
export async function pauseRadio(actor: SessionInfo, sessionId: string) {
  requirePermission(actor, "media.write");
  if (!z.string().uuid().safeParse(sessionId).success) throw bad("Diffusion invalide.");
  return withChurch(actor.churchId, async (tx) => {
    const s = (await tx.query("UPDATE live_audio_sessions SET paused_at = now() WHERE id = $1 AND status = 'live' AND mode = 'playlist' AND paused_at IS NULL RETURNING id", [sessionId])).rows[0];
    if (!s) throw new AuthError(409, "La radio n'est pas à l'antenne, ou elle est déjà en pause.");
    await audit(tx, actor, "live_audio.pause", sessionId);
    return { paused: true };
  });
}

/** Reprise : ce qui n'avait pas encore été annoncé est décalé de la durée de la pause. */
export async function resumeRadio(actor: SessionInfo, sessionId: string) {
  requirePermission(actor, "media.write");
  if (!z.string().uuid().safeParse(sessionId).success) throw bad("Diffusion invalide.");
  return withChurch(actor.churchId, async (tx) => {
    const s = (await tx.query("SELECT paused_at FROM live_audio_sessions WHERE id = $1 AND status = 'live' AND mode = 'playlist' AND paused_at IS NOT NULL FOR UPDATE", [sessionId])).rows[0];
    if (!s) throw new AuthError(409, "La radio n'est pas en pause.");
    await tx.query("UPDATE live_audio_segments SET air_at = air_at + (now() - $2::timestamptz) WHERE session_id = $1 AND air_at > $2::timestamptz", [sessionId, s.paused_at]);
    await tx.query("UPDATE live_audio_sessions SET paused_at = NULL WHERE id = $1", [sessionId]);
    await audit(tx, actor, "live_audio.resume", sessionId);
    return { paused: false };
  });
}

/** Passe au morceau suivant : coupe la partie du morceau à l'antenne qui n'a pas encore été annoncée ; le suivant (ou sa copie en boucle) enchaîne aussitôt. */
export async function skipTrack(actor: SessionInfo, sessionId: string) {
  requirePermission(actor, "media.write");
  if (!z.string().uuid().safeParse(sessionId).success) throw bad("Diffusion invalide.");
  return withChurch(actor.churchId, async (tx) => {
    const s = (await tx.query("SELECT id FROM live_audio_sessions WHERE id = $1 AND status = 'live' AND mode = 'playlist' FOR UPDATE", [sessionId])).rows[0];
    if (!s) throw new AuthError(404, "Aucune radio en cours.");
    await recycleLoops(tx, actor.churchId, true);
    const cur = (await tx.query("SELECT max(seq) AS seq FROM live_audio_segments WHERE session_id = $1 AND discontinuity AND air_at <= eff_now($1)", [sessionId])).rows[0].seq;
    if (cur === null) throw new AuthError(409, "Aucun morceau n'est à l'antenne.");
    const next = (await tx.query("SELECT min(seq) AS n FROM live_audio_segments WHERE session_id = $1 AND seq > $2 AND discontinuity", [sessionId, cur])).rows[0].n;
    if (next === null) throw new AuthError(409, "Il n'y a pas de morceau suivant. Ajoutez-en un, ou activez la répétition.");
    const first = (await tx.query("SELECT min(seq) AS f FROM live_audio_segments WHERE session_id = $1 AND seq >= $2 AND seq < $3 AND air_at > eff_now($1) + make_interval(secs => $4)", [sessionId, cur, next, SKIP_MARGIN_SECONDS])).rows[0].f;
    const dropped = first === null ? 0 : await dropRange(tx, sessionId, Number(first), Number(next) - 1);
    await audit(tx, actor, "live_audio.skip", sessionId);
    return { skipped: true, dropped };
  });
}

/** Règle la répétition. En quittant la boucle, les copies pas encore à l'antenne sont retirées de la file. */
export async function setLoopMode(actor: SessionInfo, sessionId: string, raw: unknown) {
  requirePermission(actor, "media.write");
  const p = z.object({ mode: z.enum(["off", "one", "all"]) }).strict().safeParse(raw);
  if (!z.string().uuid().safeParse(sessionId).success || !p.success) throw bad("Répétition invalide.");
  return withChurch(actor.churchId, async (tx) => {
    const s = (await tx.query("UPDATE live_audio_sessions SET loop_mode = $2 WHERE id = $1 AND status = 'live' AND mode = 'playlist' RETURNING id", [sessionId, p.data.mode])).rows[0];
    if (!s) throw new AuthError(404, "Aucune radio en cours.");
    if (p.data.mode === "off") {
      await dropFutureCopies(tx, sessionId);
    } else await recycleLoops(tx, actor.churchId, true);
    await audit(tx, actor, "live_audio.loop_" + p.data.mode, sessionId);
    return { mode: p.data.mode };
  });
}

/**
 * Boucle : tant qu'une radio est en répétition, le serveur recopie les morceaux à répéter à la suite de la file pour garder LOOP_RUNWAY_SECONDS d'avance.
 * Appelé à chaque lecture de la liste HLS ou de l'état (donc tant que quelqu'un écoute ou que le tableau de bord est ouvert) ; la radio ne s'arrête pas
 * toute seule tant que la boucle est active. Pas pendant qu'un envoi de morceaux est en cours (sauf si l'antenne va se vider), pour ne pas fausser la numérotation.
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
      const src = s.loop_mode === "one"
        ? (await tx.query(
            `WITH cur AS (SELECT COALESCE(max(seq) FILTER (WHERE discontinuity AND air_at <= now()), max(seq) FILTER (WHERE discontinuity)) AS t FROM live_audio_segments WHERE session_id = $1)
             SELECT COALESCE(g.loop_src, g.seq) AS src FROM live_audio_segments g, cur WHERE g.session_id = $1 AND g.seq = cur.t`, [s.id])).rows.map((r) => Number(r.src))
        : (await tx.query("SELECT seq FROM live_audio_segments WHERE session_id = $1 AND discontinuity AND loop_src IS NULL ORDER BY seq", [s.id])).rows.map((r) => Number(r.seq));
      if (!src.length) break;
      let seq = st.last_seq, endMs = st.end_ms, airSql = "GREATEST((SELECT air_at + duration_ms * interval '1 millisecond' FROM live_audio_segments WHERE session_id = $1 AND seq = $2), now() - make_interval(secs => $3))";
      let airAt: Date | null = null, copied = 0;
      for (const t of src) {
        const segs = (await tx.query(
          `SELECT g.duration_ms, g.data, g.track_title, g.discontinuity FROM live_audio_segments g
            WHERE g.session_id = $1 AND g.seq >= $2 AND g.seq < COALESCE((SELECT min(x.seq) FROM live_audio_segments x WHERE x.session_id = $1 AND x.seq > $2 AND x.discontinuity), 2147483647)
            ORDER BY g.seq`, [s.id, t])).rows;
        for (const [i, g] of segs.entries()) {
          seq++;
          if (airAt === null) airAt = (await tx.query(`SELECT ${airSql} AS t`, [s.id, st.last_seq, QUEUE_BACKDATE_SECONDS])).rows[0].t;
          await tx.query("INSERT INTO live_audio_segments(church_id,session_id,seq,start_ms,duration_ms,data,discontinuity,air_at,track_title,loop_src) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
            [churchId, s.id, seq, endMs, g.duration_ms, g.data, i === 0, airAt, i === 0 ? g.track_title : "", t]);
          endMs += Number(g.duration_ms); airAt = new Date(new Date(airAt!).getTime() + Number(g.duration_ms)); copied++;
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
      const win = (await tx.query("SELECT seq, duration_ms, discontinuity FROM live_audio_segments WHERE session_id = $1 AND air_at <= eff_now($1) ORDER BY seq DESC LIMIT $2", [s.id, PLAYLIST_SEGMENTS])).rows.reverse();
      if (!win.length) return null;
      const first = Number(win[0]!.seq);
      const dseq = Number(s.disc_dropped) + (await tx.query("SELECT count(*)::int AS n FROM live_audio_segments WHERE session_id = $1 AND seq > 0 AND seq < $2 AND discontinuity", [s.id, first])).rows[0].n;
      const ended = s.status === "ended";
      const out = ["#EXTM3U", "#EXT-X-VERSION:3", `#EXT-X-TARGETDURATION:${Math.ceil(Math.max(...win.map((x) => Number(x.duration_ms))) / 1000)}`, `#EXT-X-MEDIA-SEQUENCE:${first}`, `#EXT-X-DISCONTINUITY-SEQUENCE:${dseq}`];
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
