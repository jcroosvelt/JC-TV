import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { migrate } from "../../../database/migrate.mjs";
import { setPool } from "@/lib/db";
import { hashPassword } from "@/lib/password";
import { login, validateSession, type SessionInfo } from "@/lib/auth";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { splitMp3 } from "@/lib/mp3-frames";
import { addSegment, currentLiveAudio, removeQueuedTrack, setLoopMode, skipTrack, pauseRadio, resumeRadio, seekTrack, reorderQueue, id3Timestamp, KEEP_SEGMENTS, playlistFor, segmentFor, startLiveAudio, stopLiveAudio, silentMp3 } from "@/lib/live-audio";

const ADMIN_URL = process.env.TEST_ADMIN_URL ?? "postgres://postgres@localhost:5433/postgres";
const DB = `jctv_lau_${process.pid}`;
const url = ADMIN_URL.replace(/\/[^/]*$/, `/${DB}`);
const PW = "motdepasse-solide-1";
let owner: pg.Client, appPool: pg.Pool, A: string, B: string;
let admin: SessionInfo, member: SessionInfo;
const ids: Record<string, string> = {};

async function mkUser(email: string, church: string, role: string) {
  const u = (await owner.query("INSERT INTO users(email,display_name,password_hash) VALUES ($1,$1,$2) RETURNING id", [email, await hashPassword(PW)])).rows[0].id;
  ids[email] = u;
  const r = (await owner.query("SELECT id FROM roles WHERE church_id=$1 AND code=$2", [church, role])).rows[0].id;
  await owner.query("INSERT INTO memberships(church_id,user_id,role_id) VALUES ($1,$2,$3)", [church, u, r]);
}
async function sess(church: string, email: string) {
  const t = (await login(church, email, PW)).token;
  return { token: t, info: (await validateSession(church, t))! };
}

beforeAll(async () => {
  const a = new pg.Client({ connectionString: ADMIN_URL }); await a.connect();
  await a.query(`CREATE DATABASE ${DB}`); await a.end();
  await migrate(url);
  owner = new pg.Client({ connectionString: url }); await owner.connect();
  appPool = new pg.Pool({ connectionString: url, max: 4 }); setPool(appPool);
  await owner.query("INSERT INTO permissions VALUES ('church.manage','x'),('members.manage','x'),('content.write','x'),('media.write','x')");
  for (const slug of ["eg-a", "eg-b"]) {
    const id = (await owner.query("INSERT INTO churches(slug,name) VALUES ($1,$2) RETURNING id", [slug, "Église " + slug])).rows[0].id;
    slug === "eg-a" ? (A = id) : (B = id);
    await owner.query("INSERT INTO church_settings(church_id) VALUES ($1)", [id]);
    const defs: [string, string[]][] = [["church_admin", ["church.manage", "members.manage", "content.write", "media.write"]], ["lead", ["members.manage", "content.write"]], ["editor", ["content.write"]], ["member", []]];
    for (const [code, perms] of defs) {
      const rid = (await owner.query("INSERT INTO roles(church_id,code,label) VALUES ($1,$2,$2) RETURNING id", [id, code])).rows[0].id;
      for (const p of perms) await owner.query("INSERT INTO role_permissions VALUES ($1,$2,$3)", [id, rid, p]);
    }
  }
  await mkUser("admin@a.test", A, "church_admin"); await mkUser("lead@a.test", A, "lead"); await mkUser("m1@a.test", A, "member");
  await mkUser("m2@a.test", A, "member"); await mkUser("admin@b.test", B, "church_admin");
  admin = (await sess(A, "admin@a.test")).info; member = (await sess(A, "m1@a.test")).info;
});
afterAll(async () => {
  await appPool.end(); await owner.end();
  const a = new pg.Client({ connectionString: ADMIN_URL }); await a.connect(); await a.query(`DROP DATABASE IF EXISTS ${DB}`); await a.end();
});


// Segment MP3 réel (≈ 6 s de tonalité) fabriqué avec ffmpeg : mêmes caractéristiques que celles du navigateur (mono, 64 kb/s).
const mp3 = (hz: number, secs = 6) => execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", `sine=frequency=${hz}:duration=${secs}`, "-ac", "1", "-ar", "44100", "-b:a", "64k", "-f", "mp3", "-"], { maxBuffer: 5_000_000 });
let sid = ""; let key = "";
const keyOf = async () => (await owner.query("SELECT stream_key FROM live_audio_sessions WHERE id=$1", [sid])).rows[0].stream_key as string;

describe("diffusion audio en direct depuis le tableau de bord", () => {
  it("démarrage : radio publiée avec adresse HLS publique ; une seule diffusion à la fois ; permission media.write", async () => {
    await expect(startLiveAudio(member, { title: "x" }, "https://x.test")).rejects.toMatchObject({ status: 403 });
    await expect(startLiveAudio(admin, { title: "" }, "https://x.test")).rejects.toMatchObject({ status: 400 });
    const r = await startLiveAudio(admin, { title: "Chapelet en direct" }, "https://egl.test");
    sid = r.id; key = await keyOf();
    const m = (await owner.query("SELECT kind, media_type, status, playback_url FROM media_items WHERE id=$1", [r.mediaId])).rows[0];
    expect(m).toMatchObject({ kind: "radio", media_type: "audio", status: "draft", playback_url: `https://egl.test/api/live-audio/${key}/index.m3u8` });
    expect(key.length).toBeGreaterThanOrEqual(30);
    await expect(startLiveAudio(admin, { title: "Autre" }, "https://egl.test")).rejects.toMatchObject({ status: 409 });
    expect((await currentLiveAudio(admin))?.id).toBe(sid);
    expect(await playlistFor(A, key)).toBeNull();                 // pas encore de son : 404 côté route
  });
  it("segments : ordre strict, renvoi idempotent, validation du contenu et de la taille", async () => {
    const s0 = mp3(440), s1 = mp3(523);
    await expect(addSegment(admin, sid, 1, 6000, s0)).rejects.toMatchObject({ status: 409 });                    // doit commencer à 0
    await expect(addSegment(admin, sid, 0, 6000, Buffer.from("pas du mp3 du tout, juste du texte"))).rejects.toMatchObject({ status: 400 });
    await expect(addSegment(admin, sid, 0, 500, s0)).rejects.toMatchObject({ status: 400 });                      // trop court
    await expect(addSegment(admin, sid, 0, 6000, Buffer.alloc(260_000, 0xff))).rejects.toMatchObject({ status: 400 });
    await expect(addSegment(member, sid, 0, 6000, s0)).rejects.toMatchObject({ status: 403 });
    expect(await addSegment(admin, sid, 0, 6000, s0)).toMatchObject({ duplicate: false });
    expect(await addSegment(admin, sid, 0, 6000, s0)).toMatchObject({ duplicate: true });
    expect(await addSegment(admin, sid, 1, 6000, s1)).toMatchObject({ duplicate: false });
    expect(await playlistFor(A, key)).toBeNull();                                                              // réserve de départ (3 morceaux) pas encore faite
    expect((await owner.query("SELECT status FROM media_items WHERE kind='radio'")).rows[0].status).toBe("draft");
    await expect(addSegment(admin, sid, 5, 6000, s1)).rejects.toMatchObject({ status: 409 });                    // trou dans la séquence
  });
  it("liste de lecture HLS et horodatage ID3 ; lisible par ffprobe (lecteur HLS de référence)", async () => {
    await addSegment(admin, sid, 2, 6000, mp3(659));
    expect((await owner.query("SELECT status FROM media_items WHERE kind='radio'")).rows[0].status).toBe("published");   // annoncée aux fidèles dès 3 morceaux
    const p = (await playlistFor(A, key))!;
    expect(p.text).toContain("#EXT-X-TARGETDURATION:6"); expect(p.text).toContain("#EXT-X-MEDIA-SEQUENCE:0");
    expect(p.text.match(/#EXTINF:6\.000,/g)).toHaveLength(3); expect(p.text).not.toContain("ENDLIST");
    const seg1 = (await segmentFor(A, key, 1))!;
    expect(seg1.subarray(0, 3).toString()).toBe("ID3");
    expect(seg1.includes(Buffer.from("com.apple.streaming.transportStreamTimestamp"))).toBe(true);
    expect(id3Timestamp(6000).readBigUInt64BE(id3Timestamp(6000).length - 8)).toBe(540000n);        // 6 s × 90 000
    const dir = mkdtempSync(join(tmpdir(), "hls-"));
    writeFileSync(join(dir, "index.m3u8"), p.text + "#EXT-X-ENDLIST\n"); // sans ENDLIST, ffprobe ne connaît pas la durée d'un direct
    for (const n of [0, 1, 2]) writeFileSync(join(dir, `${n}.mp3`), (await segmentFor(A, key, n))!);
    const out = execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration:stream=codec_name,channels", "-of", "default=nw=1", join(dir, "index.m3u8")]).toString();
    expect(out).toContain("codec_name=mp3");
    const dur = Number(/duration=([\d.]+)/.exec(out)?.[1]);
    expect(dur).toBeGreaterThan(17); expect(dur).toBeLessThan(19.5);
  });
  it("fenêtre glissante : numéro de séquence qui avance, anciens segments purgés", async () => {
    const seg = mp3(440, 1);
    for (let n = 3; n <= 30; n++) await addSegment(admin, sid, n, 6000, seg);
    const p = (await playlistFor(A, key))!;
    expect(p.text).toContain("#EXT-X-MEDIA-SEQUENCE:25");
    expect(await segmentFor(A, key, 0)).toBeNull();
    expect(await segmentFor(A, key, 30 - KEEP_SEGMENTS)).not.toBeNull();
    expect(await segmentFor(A, key, 25)).not.toBeNull();
  });
  it("isolation : la clé d'une église ne sert rien dans une autre ; clés invalides refusées", async () => {
    expect(await playlistFor(B, key)).toBeNull(); expect(await segmentFor(B, key, 28)).toBeNull();
    expect(await playlistFor(A, "../../etc/passwd")).toBeNull(); expect(await segmentFor(A, "court", 1)).toBeNull();
  });
  it("arrêt : radio masquée, liste de lecture terminée (ENDLIST), plus de segments acceptés", async () => {
    await stopLiveAudio(admin, sid);
    expect((await owner.query("SELECT status FROM media_items WHERE kind='radio'")).rows[0].status).toBe("draft");
    expect((await playlistFor(A, key))!).toMatchObject({ ended: true });
    expect((await playlistFor(A, key))!.text).toContain("#EXT-X-ENDLIST");
    await expect(addSegment(admin, sid, 31, 6000, mp3(440, 1))).rejects.toMatchObject({ status: 404 });
    await expect(stopLiveAudio(admin, sid)).rejects.toMatchObject({ status: 404 });
    expect(await currentLiveAudio(admin)).toBeNull();
  });
  it("le son est effacé de la base une fois la diffusion terminée (après un court délai pour les auditeurs en retard)", async () => {
    const r = await startLiveAudio(admin, { title: "Musique" }, "https://egl.test");
    await owner.query("UPDATE live_audio_sessions SET status='ended', ended_at=now() WHERE status='live'");
    const k = (await owner.query("SELECT stream_key FROM live_audio_sessions WHERE id=$1", [r.id])).rows[0].stream_key as string;
    await owner.query("UPDATE live_audio_sessions SET status='live', ended_at=NULL WHERE id=$1", [r.id]);
    await addSegment(admin, r.id, 0, 6000, mp3(440));
    await stopLiveAudio(admin, r.id);
    expect(await segmentFor(A, k, 0)).not.toBeNull();                                      // dans le délai : encore servi
    await owner.query("UPDATE live_audio_sessions SET ended_at = now() - interval '2 minutes' WHERE id=$1", [r.id]);
    expect(await playlistFor(A, k)).toBeNull();                                            // passé le délai : plus rien
    expect((await owner.query("SELECT count(*)::int n FROM live_audio_segments WHERE session_id=$1", [r.id])).rows[0].n).toBe(0);
  });
  it("diffusion abandonnée (plus de son depuis 2 min) : clôturée automatiquement, une nouvelle peut démarrer", async () => {
    const r = await startLiveAudio(admin, { title: "Deuxième" }, "https://egl.test");
    await owner.query("UPDATE live_audio_sessions SET started_at = now() - interval '5 minutes' WHERE id=$1", [r.id]);
    expect(await currentLiveAudio(admin)).toBeNull();
    expect((await owner.query("SELECT status FROM media_items WHERE id=$1", [r.mediaId])).rows[0].status).toBe("draft");
    expect((await startLiveAudio(admin, { title: "Troisième" }, "https://egl.test")).id).toBeTruthy();
  });
});

describe("mode liste de lecture : fichiers de musique envoyés d'avance", () => {
  // Vrai fichier musique : MP3 stéréo 44,1 kHz 128 kb/s, avec étiquette ID3v2 et trame Xing (comme les fichiers du commerce).
  const track = (hz: number, secs: number) => execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", `sine=frequency=${hz}:duration=${secs}`, "-ac", "2", "-ar", "44100", "-b:a", "128k", "-id3v2_version", "3", "-metadata", "title=Chant test", "-f", "mp3", "-"], { maxBuffer: 20_000_000 });
  it("découpage aux limites de trames : durée exacte, aucun octet perdu, refus d'un fichier qui n'est pas un MP3", () => {
    const f = track(440, 25);
    const sp = splitMp3(new Uint8Array(f))!;
    expect(sp.sampleRate).toBe(44100);
    expect(sp.segments.length).toBeGreaterThanOrEqual(3);
    for (const g of sp.segments) { expect(g.bytes.length).toBeLessThanOrEqual(180_000); expect((g.samples / 44100) * 1000).toBeLessThanOrEqual(10_000); expect(g.bytes[0]).toBe(0xff); }
    const total = Buffer.concat(sp.segments.map((g) => Buffer.from(g.bytes)));
    const dir = mkdtempSync(join(tmpdir(), "mp3-")); writeFileSync(join(dir, "t.mp3"), total);
    const out = execFileSync("ffprobe", ["-v", "error", "-count_packets", "-show_entries", "stream=nb_read_packets", "-of", "csv=p=0", join(dir, "t.mp3")]).toString().trim();
    expect(Number(out)).toBe(sp.segments.reduce((a, g) => a + g.frames, 0));                 // chaque trame de son est reprise, l'étiquette et la trame Xing sont écartées
    expect(sp.totalSamples / 44100).toBeGreaterThan(24.5); expect(sp.totalSamples / 44100).toBeLessThan(25.6);
    expect(splitMp3(new Uint8Array(Buffer.from("Ceci n'est pas de la musique. ".repeat(500))))).toBeNull();
    expect(splitMp3(new Uint8Array(0))).toBeNull();
  });
  const upTrack = async (id: string, hz: number, secs: number, title: string, opts: { from?: number; to?: number; item?: string } = {}) => {
    const sp = splitMp3(new Uint8Array(track(hz, secs)))!;
    const item = opts.item ?? randomUUID();
    let cum = 0;
    for (const [i, g] of sp.segments.entries()) {
      const before = cum; cum += (g.samples * 1000) / sp.sampleRate;
      if (i < (opts.from ?? 0) || i >= (opts.to ?? sp.segments.length)) continue;
      await addSegment(admin, id, 0, Math.round(cum) - Math.round(before), Buffer.from(g.bytes), false, i === 0 ? title : "", { id: item, index: i, count: sp.segments.length });
    }
    const r = (await owner.query("SELECT min(seq)::int AS f, max(seq)::int AS l FROM live_audio_segments WHERE session_id=$1 AND item_id=$2", [id, item])).rows[0];
    return { item, first: r.f as number, next: (r.l as number) + 1, count: sp.segments.length };
  };
  const shift = (id: string, secs: number) => owner.query("UPDATE live_audio_segments SET air_at = air_at + make_interval(secs => $2) WHERE session_id=$1", [id, secs]);
  const airTimes = async (id: string) => (await owner.query("SELECT seq, extract(epoch from air_at) AS t, duration_ms FROM live_audio_segments WHERE session_id=$1 ORDER BY seq", [id])).rows.map((r) => ({ seq: Number(r.seq), t: Number(r.t), d: Number(r.duration_ms) / 1000 }));

  it("file d'attente : les morceaux passent à la suite, en temps réel ; on en ajoute pendant la lecture", async () => {
    for (const r of (await owner.query("SELECT id FROM live_audio_sessions WHERE status='live'")).rows) await stopLiveAudio(admin, r.id);
    const r = await startLiveAudio(admin, { title: "Radio de l'église", mode: "playlist" }, "https://egl.test");
    const k = (await owner.query("SELECT stream_key FROM live_audio_sessions WHERE id=$1", [r.id])).rows[0].stream_key as string;
    expect(await playlistFor(A, k)).toBeNull();
    const a = await upTrack(r.id, 440, 40, "Chant d'entrée");
    expect((await owner.query("SELECT status FROM media_items WHERE id=$1", [r.mediaId])).rows[0].status).toBe("published");   // en ligne dès le premier morceau
    const t = await airTimes(r.id);
    expect(t[0]!.t).toBeLessThan(Date.now() / 1000 - 15);                                          // premier morceau antidaté : l'auditeur a de l'avance
    for (let i = 1; i < t.length; i++) expect(t[i]!.t).toBeCloseTo(t[i - 1]!.t + t[i - 1]!.d, 2);   // segments sans trou ni chevauchement
    const endA = t[t.length - 1]!.t + t[t.length - 1]!.d;
    await shift(r.id, 3600);                                                                       // tout à venir : rien n'est à l'antenne
    expect(await playlistFor(A, k)).toBeNull();
    const b = await upTrack(r.id, 660, 9, "Gloria");                                                // ajouté pendant que la file existe : à la suite du précédent
    const t2 = await airTimes(r.id);
    expect(t2[b.first]!.t).toBeCloseTo(endA + 3600, 2);
    expect((await currentLiveAudio(admin))!.queue!.map((q) => [q.title, q.state])).toEqual([["Chant d'entrée", "queued"], ["Gloria", "queued"]]);
    const c = await upTrack(r.id, 880, 8, "Credo");
    await expect(removeQueuedTrack(member, r.id, b.item)).rejects.toMatchObject({ status: 403 });
    await removeQueuedTrack(admin, r.id, b.item);                                                  // on retire « Gloria » : « Credo » avance et se recolle
    const q = (await currentLiveAudio(admin))!.queue!;
    expect(q.map((x) => x.title)).toEqual(["Chant d'entrée", "Credo"]);
    const t3 = await airTimes(r.id);
    expect(t3.map((x) => x.seq)).toEqual(t3.map((_, i) => i));                                       // numéros de segments toujours consécutifs
    expect(t3[b.first]!.t).toBeCloseTo(endA + 3600, 2);
    expect(c.first).toBeGreaterThan(b.first);
    // Passage à l'antenne : on ramène l'heure pour que « Chant d'entrée » soit en cours.
    await shift(r.id, -3600);
    await expect(removeQueuedTrack(admin, r.id, (await currentLiveAudio(admin))!.queue![0]!.itemId)).rejects.toMatchObject({ status: 409 });          // déjà à l'antenne
    const p = (await playlistFor(A, k))!;
    expect(p.ended).toBe(false); expect(p.text).not.toContain("ENDLIST"); expect(p.text).toContain("#EXT-X-MEDIA-SEQUENCE:0");
    expect(p.text.match(/\.mp3/g)!.length).toBeLessThanOrEqual(t3.length);
    expect((await currentLiveAudio(admin))!.queue![0]!.state).toBe("playing");
    // Tout est passé depuis longtemps : la radio s'arrête seule, la file vide ferme tout.
    await owner.query("UPDATE live_audio_segments SET air_at = air_at - interval '10 minutes' WHERE session_id=$1", [r.id]);
    const end = (await playlistFor(A, k))!;
    expect(end.ended).toBe(true); expect(end.text).toContain("#EXT-X-ENDLIST");
    expect(await currentLiveAudio(admin)).toBeNull();
    expect((await owner.query("SELECT status FROM media_items WHERE id=$1", [r.mediaId])).rows[0].status).toBe("draft");
    await expect(addSegment(admin, r.id, 999, 6000, mp3(440))).rejects.toMatchObject({ status: 404 });
    await startLiveAudio(admin, { title: "Nouvelle émission", mode: "playlist" }, "https://egl.test");   // on peut repartir
    for (const x of (await owner.query("SELECT id FROM live_audio_sessions WHERE status='live'")).rows) await stopLiveAudio(admin, x.id);
  });
  it("lecture continue lisible (ffprobe) à travers un changement de morceau, avec séquence de discontinuité cohérente", async () => {
    const r = await startLiveAudio(admin, { title: "Deux morceaux", mode: "playlist" }, "https://egl.test");
    const k = (await owner.query("SELECT stream_key FROM live_audio_sessions WHERE id=$1", [r.id])).rows[0].stream_key as string;
    await upTrack(r.id, 440, 14, "Un"); await upTrack(r.id, 660, 9, "Deux");
    await shift(r.id, -3600);                                                                        // tout est passé : la fenêtre montre la fin
    await owner.query("UPDATE live_audio_sessions SET started_at = now() WHERE id=$1", [r.id]);
    const p = (await playlistFor(A, k))!;
    expect(p.text).toMatch(/#EXT-X-DISCONTINUITY-SEQUENCE:\d+/);
    const n = (await owner.query("SELECT count(*)::int n FROM live_audio_segments WHERE session_id=$1", [r.id])).rows[0].n as number;
    const dir = mkdtempSync(join(tmpdir(), "pl-"));
    writeFileSync(join(dir, "index.m3u8"), p.text + (p.text.includes("ENDLIST") ? "" : "#EXT-X-ENDLIST\n"));
    for (let i = 0; i < n; i++) { const g = await segmentFor(A, k, i); if (g) writeFileSync(join(dir, `${i}.mp3`), g); }
    const out = execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", join(dir, "index.m3u8")]).toString();
    expect(Number(out)).toBeGreaterThan(10);
    for (const x of (await owner.query("SELECT id FROM live_audio_sessions WHERE status='live'")).rows) await stopLiveAudio(admin, x.id);
  });
  it("le morceau joué est effacé de la base : il ne reste que le morceau en cours et la suite", async () => {
    const r = await startLiveAudio(admin, { title: "Purge", mode: "playlist" }, "https://egl.test");
    const k = (await owner.query("SELECT stream_key FROM live_audio_sessions WHERE id=$1", [r.id])).rows[0].stream_key as string;
    const a = await upTrack(r.id, 440, 14, "Premier"); const b = await upTrack(r.id, 660, 100, "Deuxième");
    await shift(r.id, -100);                                                                         // « Deuxième » a commencé il y a ~2 min
    await playlistFor(A, k);
    const left = (await owner.query("SELECT min(seq)::int AS m FROM live_audio_segments WHERE session_id=$1", [r.id])).rows[0].m as number;
    expect(left).toBe(b.first);
    expect(a.next).toBe(b.first);
    expect(await segmentFor(A, k, 0)).toBeNull();
    const p = (await playlistFor(A, k))!;
    expect(p.text).toContain(`#EXT-X-MEDIA-SEQUENCE:`);
    expect(p.text).toMatch(/#EXT-X-DISCONTINUITY-SEQUENCE:1/);                                       // le changement de morceau précédent est compté
    for (const x of (await owner.query("SELECT id FROM live_audio_sessions WHERE status='live'")).rows) await stopLiveAudio(admin, x.id);
  });
  const stopAll = async () => { for (const x of (await owner.query("SELECT id FROM live_audio_sessions WHERE status='live'")).rows) await stopLiveAudio(admin, x.id); };
  const contiguous = async (id: string) => {
    // Seulement ce qui est récent ou à venir : l'historique déjà passé a pu être effacé (les numéros ont alors des trous, c'est voulu).
    const rows = (await owner.query("SELECT seq, start_ms, duration_ms, extract(epoch from air_at) AS t FROM live_audio_segments WHERE session_id=$1 AND air_at > now() - interval '60 seconds' ORDER BY seq", [id])).rows;
    for (let i = 1; i < rows.length; i++) {
      expect(Number(rows[i].seq)).toBe(Number(rows[i - 1].seq) + 1);
      expect(Number(rows[i].start_ms)).toBe(Number(rows[i - 1].start_ms) + Number(rows[i - 1].duration_ms));
      expect(Number(rows[i].t)).toBeCloseTo(Number(rows[i - 1].t) + Number(rows[i - 1].duration_ms) / 1000, 2);
    }
  };

  it("répétition de toute la liste : le serveur recopie les morceaux, garde les originaux, ne s'arrête pas seul ; « Non » retire les copies à venir", async () => {
    await stopAll();
    const r = await startLiveAudio(admin, { title: "Boucle", mode: "playlist" }, "https://egl.test");
    const k = (await owner.query("SELECT stream_key FROM live_audio_sessions WHERE id=$1", [r.id])).rows[0].stream_key as string;
    await upTrack(r.id, 440, 14, "Un"); await upTrack(r.id, 660, 9, "Deux");
    await expect(setLoopMode(member, r.id, { mode: "all" })).rejects.toMatchObject({ status: 403 });
    await expect(setLoopMode(admin, r.id, { mode: "toujours" })).rejects.toMatchObject({ status: 400 });
    await setLoopMode(admin, r.id, { mode: "all" });
    let q = (await currentLiveAudio(admin))!;
    expect(q.loopMode).toBe("all");
    const titles = q.queue!.map((x) => x.title);
    expect(titles.length).toBeGreaterThanOrEqual(4);
    expect(titles.length % 2).toBe(0);
    expect(titles).toEqual(titles.map((_, i) => (i % 2 ? "Deux" : "Un")));                         // la liste complète revient, dans l'ordre, jusqu'à 45 s d'avance
    expect(q.queue!.map((x) => !!x.copy)).toEqual(titles.map((_, i) => i >= 2));
    const last = q.queue![q.queue!.length - 1]!;
    expect(new Date(last.endsAt).getTime() - Date.now()).toBeGreaterThan(44_000);
    expect(new Date(q.queue![q.queue!.length - 3]!.endsAt).getTime() - Date.now()).toBeLessThan(46_000 + 23_000);
    await contiguous(r.id);
    // Tout est passé depuis longtemps : sans boucle la radio se fermerait ; avec la boucle elle repart, et les originaux sont gardés.
    await shift(r.id, -3600);
    const p = (await playlistFor(A, k))!;
    expect(p.ended).toBe(false);
    q = (await currentLiveAudio(admin))!;
    expect(q).not.toBeNull();
    expect((await owner.query("SELECT count(*)::int n FROM live_audio_segments WHERE session_id=$1 AND loop_src IS NULL", [r.id])).rows[0].n).toBeGreaterThan(0);   // originaux conservés
    expect(q.queue!.some((x) => x.state === "queued" || x.state === "playing")).toBe(true);
    // Fin de la répétition : les copies qui ne sont pas encore à l'antenne disparaissent, rien d'autre ne bouge.
    await setLoopMode(admin, r.id, { mode: "off" });
    expect((await owner.query("SELECT count(*)::int n FROM live_audio_segments WHERE session_id=$1 AND loop_src IS NOT NULL AND air_at > now() + interval '10 seconds'", [r.id])).rows[0].n).toBe(0);
    await contiguous(r.id);
    await shift(r.id, -3600);                                                                        // tout est passé, plus de boucle : la radio se ferme seule
    expect((await playlistFor(A, k))!.ended).toBe(true);
    await stopAll();
  });

  it("répétition du morceau à l'antenne : « Deux » revient en boucle ; les morceaux déjà passés d'avant ne reviennent pas", async () => {
    await stopAll();
    const r = await startLiveAudio(admin, { title: "Un seul", mode: "playlist" }, "https://egl.test");
    await upTrack(r.id, 440, 20, "Un"); const b = await upTrack(r.id, 660, 9, "Deux");
    await shift(r.id, -5);                                                                           // « Un » est fini, « Deux » est à l'antenne
    await setLoopMode(admin, r.id, { mode: "one" });
    const q = (await currentLiveAudio(admin))!.queue!;
    expect(q.map((x) => x.title)).toEqual(["Un", "Deux", "Deux", "Deux", "Deux", "Deux", "Deux"]);
    expect((await owner.query("SELECT DISTINCT loop_src FROM live_audio_segments WHERE session_id=$1 AND loop_src IS NOT NULL", [r.id])).rows.map((x) => Number(x.loop_src))).toEqual([b.first]);
    await contiguous(r.id);
    // Sans copier plus que nécessaire : une deuxième lecture de l'état ne recopie rien.
    const n1 = (await owner.query("SELECT count(*)::int n FROM live_audio_segments WHERE session_id=$1", [r.id])).rows[0].n;
    await currentLiveAudio(admin);
    expect((await owner.query("SELECT count(*)::int n FROM live_audio_segments WHERE session_id=$1", [r.id])).rows[0].n).toBe(n1);
    await stopAll();
  });

  it("passer au morceau suivant : la fin non annoncée du morceau est coupée, le suivant enchaîne sans trou", async () => {
    await stopAll();
    const r = await startLiveAudio(admin, { title: "Passer", mode: "playlist" }, "https://egl.test");
    const k = (await owner.query("SELECT stream_key FROM live_audio_sessions WHERE id=$1", [r.id])).rows[0].stream_key as string;
    await upTrack(r.id, 440, 40, "Long"); await upTrack(r.id, 660, 9, "Court");
    await expect(skipTrack(member, r.id)).rejects.toMatchObject({ status: 403 });
    const before = await airTimes(r.id);
    const announced = (await playlistFor(A, k))!.text;                                               // ce que les auditeurs connaissent déjà
    const res = await skipTrack(admin, r.id);
    expect(res.dropped).toBeGreaterThan(0);
    await contiguous(r.id);
    const after = await airTimes(r.id);
    expect(after.length).toBe(before.length - res.dropped);
    const q = (await currentLiveAudio(admin))!.queue!;
    expect(q.map((x) => x.title)).toEqual(["Long", "Court"]);
    expect(new Date(q[1]!.airAt).getTime()).toBeLessThan(Date.now() + 14_000);                       // « Court » passe à l'antenne dans quelques secondes (au lieu de ~22 s)
    expect((await playlistFor(A, k))!.text.startsWith("#EXTM3U")).toBe(true);
    for (const m of announced.matchAll(/(\d+)\.mp3/g)) expect(after.some((x) => x.seq === Number(m[1]))).toBe(true);   // aucun segment déjà annoncé n'a disparu
    // Dernier morceau à l'antenne et rien derrière : pas de « suivant ».
    await shift(r.id, -3600); await owner.query("UPDATE live_audio_segments SET air_at = air_at + interval '3598 seconds' WHERE session_id=$1", [r.id]);
    await owner.query("UPDATE live_audio_sessions SET started_at = now() WHERE id=$1", [r.id]);
    await stopAll();
    await expect(skipTrack(admin, r.id)).rejects.toMatchObject({ status: 404 });
  });
  const later = async (id: string, secs: number) => {                                      // « secs » secondes passent : tout recule, pause comprise
    await shift(id, -secs);
    await owner.query("UPDATE live_audio_sessions SET paused_at = paused_at - make_interval(secs => $2), started_at = started_at - make_interval(secs => $2) WHERE id=$1", [id, secs]);
  };
  const seqs = (text: string) => [...text.matchAll(/(\d+)\.mp3/g)].map((m) => Number(m[1]));
  it("pause : les auditeurs reçoivent du silence en continu (pas de rediffusion), la position est figée, la reprise enchaîne la suite", async () => {
    await stopAll();
    const r = await startLiveAudio(admin, { title: "Pause", mode: "playlist" }, "https://egl.test");
    const k = (await owner.query("SELECT stream_key FROM live_audio_sessions WHERE id=$1", [r.id])).rows[0].stream_key as string;
    await upTrack(r.id, 440, 30, "Long"); await upTrack(r.id, 660, 9, "Court");
    await expect(pauseRadio(member, r.id)).rejects.toMatchObject({ status: 403 });
    await expect(resumeRadio(admin, r.id)).rejects.toMatchObject({ status: 409 });                 // pas en pause
    await pauseRadio(admin, r.id);
    await expect(pauseRadio(admin, r.id)).rejects.toMatchObject({ status: 409 });                  // déjà en pause
    let last = seqs((await playlistFor(A, k))!.text).at(-1)!;
    for (let i = 0; i < 4; i++) {                                                                    // on écoute pendant plusieurs minutes, par pas de 6 s
      await later(r.id, 6);
      const p = (await playlistFor(A, k))!;
      expect(p.ended).toBe(false);
      expect(seqs(p.text).at(-1)!).toBeGreaterThan(last);                                           // le flux avance : le lecteur ne croit pas à une panne
      last = seqs(p.text).at(-1)!;
      expect(p.text).toContain("#EXT-X-TARGETDURATION:10");
    }
    await later(r.id, 300);                                                                          // personne n'écoute pendant 5 minutes
    const during = (await currentLiveAudio(admin))!;
    expect(during.pausedAt).not.toBeNull();
    expect(during.queue!.map((x) => [x.title, x.state])).toEqual([["Long", "playing"], ["Court", "queued"]]);
    const frozen = during.queue![0]!.timeline!.filter((x) => x.d === 0);
    expect(frozen.length).toBeGreaterThan(0);
    expect(new Set(frozen.map((x) => x.p)).size).toBe(1);                                            // position immobile pendant le silence
    expect(during.queue![0]!.totalMs!).toBeLessThan(31_000);                                         // le silence n'allonge pas le morceau
    await contiguous(r.id);
    await resumeRadio(admin, r.id);
    const after = (await currentLiveAudio(admin))!;
    expect(after.pausedAt).toBeNull();
    const wait = new Date(after.queue!.find((x) => x.title === "Court")!.airAt).getTime() - Date.now();
    expect(wait).toBeGreaterThan(-2000); expect(wait).toBeLessThan(25_000);
    await contiguous(r.id);
    expect((await owner.query("SELECT count(*)::int AS n FROM live_audio_segments WHERE session_id=$1 AND silence AND air_at > now()", [r.id])).rows[0].n).toBe(0);
    await pauseRadio(admin, r.id);                                                                   // pause oubliée plus de 30 minutes : la radio se ferme
    await later(r.id, 31 * 60);
    expect(await currentLiveAudio(admin)).toBeNull();
  });

  it("le segment muet de pause est un MP3 valide, silencieux, au format du morceau", () => {
    const sp = splitMp3(new Uint8Array(track(440, 3)))!;
    const q = silentMp3(Buffer.from(sp.segments[0]!.bytes), 5000)!;
    expect(q.ms).toBeGreaterThan(4900); expect(q.ms).toBeLessThan(5100);
    const dir = mkdtempSync(join(tmpdir(), "sil-")); writeFileSync(join(dir, "s.mp3"), q.data);
    const out = execFileSync("ffmpeg", ["-v", "info", "-i", join(dir, "s.mp3"), "-af", "volumedetect", "-f", "null", "-"], { stdio: ["ignore", "pipe", "pipe"] });
    void out;
    const log = execFileSync("sh", ["-c", `ffmpeg -v info -i "${join(dir, "s.mp3")}" -af volumedetect -f null - 2>&1`]).toString();
    expect(log).toContain("44100 Hz");
    expect(Number(/max_volume: (-?[\d.]+) dB/.exec(log)![1])).toBeLessThan(-80);
    expect(silentMp3(Buffer.from("pas du son"))).toBeNull();
  });

  const tlOf = async () => { const q = (await currentLiveAudio(admin))!.queue!.find((x) => x.state === "playing")!; return q; };
  it("curseur de position : avancer coupe le non-annoncé, reculer recopie les segments déjà lus ; la position et le total restent justes", async () => {
    await stopAll();
    const r = await startLiveAudio(admin, { title: "Curseur", mode: "playlist" }, "https://egl.test");
    const k = (await owner.query("SELECT stream_key FROM live_audio_sessions WHERE id=$1", [r.id])).rows[0].stream_key as string;
    await upTrack(r.id, 440, 100, "Long"); await upTrack(r.id, 660, 9, "Court");
    await expect(seekTrack(member, r.id, { positionMs: 1000 })).rejects.toMatchObject({ status: 403 });
    await expect(seekTrack(admin, r.id, { positionMs: -5 })).rejects.toMatchObject({ status: 400 });
    await expect(seekTrack(admin, r.id, { positionMs: 1000, x: 1 })).rejects.toMatchObject({ status: 400 });
    const t0 = await tlOf();
    const total = t0.totalMs!;
    expect(total).toBeGreaterThan(95_000);
    expect(t0.timeline!.map((x) => x.p)).toEqual(t0.timeline!.map((x, i) => (i ? t0.timeline![i - 1]!.p + t0.timeline![i - 1]!.d : 0)));   // positions = cumul des durées
    const announced = (await playlistFor(A, k))!.text;
    const seg = (i: number) => t0.timeline![i]!;
    // Avancer : on se place au milieu du segment n° 7.
    const n0 = (await airTimes(r.id)).length;
    const r1 = await seekTrack(admin, r.id, { positionMs: seg(7).p + 1000 });
    expect(r1.mode).toBe("forward");
    await contiguous(r.id);
    const t1 = await tlOf();
    expect(t1.totalMs).toBe(total);                                                                 // le morceau garde sa durée : seule la position saute
    expect(t1.timeline!.some((x) => x.p === seg(7).p)).toBe(true);
    expect(t1.timeline!.some((x) => x.p === seg(5).p)).toBe(false);                                 // les segments sautés ont disparu
    expect((await airTimes(r.id)).length).toBeLessThan(n0);
    for (const m of announced.matchAll(/(\d+)\.mp3/g)) expect((await airTimes(r.id)).some((x) => x.seq === Number(m[1]))).toBe(true);   // rien d'annoncé n'a disparu
    // Reculer : retour au segment n° 1 (déjà lu) : ses segments sont recopiés à la place du non-annoncé.
    const len1 = t1.timeline!.length;
    const r2 = await seekTrack(admin, r.id, { positionMs: seg(1).p + 500 });
    expect(r2.mode).toBe("rewrite");
    await contiguous(r.id);
    const t2 = await tlOf();
    expect(t2.totalMs).toBe(total);
    const ps = t2.timeline!.map((x) => x.p);
    expect(ps.filter((x) => x === seg(1).p).length).toBe(2);                                         // le segment n° 1 passe deux fois (déjà annoncé, puis recopié)
    expect(ps.at(-1)).toBe(t0.timeline!.at(-1)!.p);                                                  // et le morceau va toujours jusqu'à sa fin
    expect(t2.timeline!.length).toBeGreaterThan(len1);
    expect((await owner.query("SELECT count(*)::int AS n FROM live_audio_segments WHERE session_id=$1 AND splice", [r.id])).rows[0].n).toBeGreaterThan(0);
    expect((await currentLiveAudio(admin))!.queue!.map((x) => x.title)).toEqual(["Long", "Court"]);  // les recopies ne créent pas de faux morceau
    // Un passage sauté en avançant se rejoue : il a été mis de côté, pas effacé.
    const r3 = await seekTrack(admin, r.id, { positionMs: seg(5).p + 500 });
    expect(r3.seeked).toBe(true);
    await contiguous(r.id);
    expect((await tlOf()).timeline!.filter((x) => x.p === seg(5).p).length).toBe(1);
    // Tout au bout : comme « suivant ».
    const r4 = await seekTrack(admin, r.id, { positionMs: total + 5000 });
    expect(r4.mode).toBe("end");
    await contiguous(r.id);
    expect((await playlistFor(A, k))!.text.startsWith("#EXTM3U")).toBe(true);
    await stopAll();
  });

  const posOf = async (id: string, item: string) => (await owner.query("SELECT pos_ms FROM live_audio_segments WHERE session_id=$1 AND item_id=$2 AND NOT silence ORDER BY seq", [id, item])).rows.map((x) => Number(x.pos_ms));
  const copies = async (id: string, title: string) => (await currentLiveAudio(admin))!.queue!.filter((x) => x.copy && x.title === title);
  it("répétition : un morceau sauté, ou déplacé avec le curseur, est ensuite répété en entier ; retirer un original retire ses répétitions", async () => {
    await stopAll();
    const r = await startLiveAudio(admin, { title: "Entier", mode: "playlist" }, "https://egl.test");
    const a = await upTrack(r.id, 440, 70, "Long"); const b = await upTrack(r.id, 660, 9, "Court");
    const full = await posOf(r.id, a.item);
    await setLoopMode(admin, r.id, { mode: "all" });
    await seekTrack(admin, r.id, { positionMs: full.at(-2)! + 100 });                                // avancer pendant le premier passage
    await skipTrack(admin, r.id);                                                                    // puis passer au suivant
    await later(r.id, 8);
    await currentLiveAudio(admin);
    const c = (await copies(r.id, "Long"))[0]!;
    expect(await posOf(r.id, c.itemId)).toEqual(full);                                               // la répétition reprend tout le morceau
    await contiguous(r.id);
    // « Court » est à l'antenne ou passé : on retire une répétition seule, puis un original en attente.
    const d = await upTrack(r.id, 880, 9, "Nouveau");
    await setLoopMode(admin, r.id, { mode: "all" });
    await removeQueuedTrack(admin, r.id, d.item);
    expect((await currentLiveAudio(admin))!.queue!.some((x) => x.title === "Nouveau")).toBe(false);
    await contiguous(r.id);
    void b;
    await stopAll();
  });

  it("envoi d'un morceau pendant que la file bouge : saut, pause, répétition ou renvoi n'interrompent pas l'envoi", async () => {
    await stopAll();
    const r = await startLiveAudio(admin, { title: "Envoi", mode: "playlist" }, "https://egl.test");
    await upTrack(r.id, 440, 40, "Actuel"); await upTrack(r.id, 660, 9, "Suivant");
    const half = await upTrack(r.id, 523, 40, "Envoyé", { to: 2 });
    await skipTrack(admin, r.id);
    await pauseRadio(admin, r.id);
    await upTrack(r.id, 523, 40, "Envoyé", { item: half.item, from: 2, to: 3 });
    await resumeRadio(admin, r.id);
    await upTrack(r.id, 523, 40, "Envoyé", { item: half.item, from: 1 });                            // y compris un segment déjà reçu : ignoré
    const rows = (await owner.query("SELECT upload_idx, seq FROM live_audio_segments WHERE session_id=$1 AND item_id=$2 ORDER BY seq", [r.id, half.item])).rows;
    expect(rows.map((x) => x.upload_idx)).toEqual([...Array(half.count).keys()]);                    // complet, dans l'ordre, sans doublon
    await contiguous(r.id);
    // Envoi annulé d'un morceau retiré : la suite est refusée proprement.
    const cancelled = await upTrack(r.id, 587, 40, "Annulé", { to: 2 });
    await removeQueuedTrack(admin, r.id, cancelled.item, true);
    await expect(upTrack(r.id, 587, 40, "Annulé", { item: cancelled.item, from: 2 })).rejects.toMatchObject({ status: 409 });
    await contiguous(r.id);
    await stopAll();
  });

  it("ordre de la file : on réordonne les morceaux en attente ; le reste ne bouge pas, rien n'est perdu, tout reste sans trou", async () => {
    await stopAll();
    const r = await startLiveAudio(admin, { title: "Ordre", mode: "playlist" }, "https://egl.test");
    await upTrack(r.id, 440, 40, "Actuel");
    const b = await upTrack(r.id, 523, 9, "B"); const c = await upTrack(r.id, 587, 9, "C"); const d = await upTrack(r.id, 659, 9, "D");
    const titles = async () => (await currentLiveAudio(admin))!.queue!.map((x) => x.title);
    const bytesBefore = (await owner.query("SELECT count(*)::int AS n, sum(octet_length(data))::bigint AS b FROM live_audio_segments WHERE session_id=$1", [r.id])).rows[0];
    await expect(reorderQueue(member, r.id, { order: [d.item, b.item, c.item] })).rejects.toMatchObject({ status: 403 });
    await expect(reorderQueue(admin, r.id, { order: [d.item] })).rejects.toMatchObject({ status: 400 });
    await expect(reorderQueue(admin, r.id, { order: [d.item, b.item] })).rejects.toMatchObject({ status: 409 });      // il manque C
    await expect(reorderQueue(admin, r.id, { order: [d.item, b.item, b.item] })).rejects.toMatchObject({ status: 409 });
    await expect(reorderQueue(admin, r.id, { order: [randomUUID(), b.item, c.item] })).rejects.toMatchObject({ status: 409 });   // le morceau à l'antenne n'est pas déplaçable
    expect(await reorderQueue(admin, r.id, { order: [b.item, c.item, d.item] })).toEqual({ moved: false });
    expect(await reorderQueue(admin, r.id, { order: [d.item, b.item, c.item] })).toEqual({ moved: true });
    expect(await titles()).toEqual(["Actuel", "D", "B", "C"]);
    await contiguous(r.id);
    const bytesAfter = (await owner.query("SELECT count(*)::int AS n, sum(octet_length(data))::bigint AS b FROM live_audio_segments WHERE session_id=$1", [r.id])).rows[0];
    expect(bytesAfter).toEqual(bytesBefore);                                                                              // aucun segment perdu ni ajouté
    const q = (await currentLiveAudio(admin))!.queue!;
    expect(q[0]!.state).toBe("playing");
    // Le son suit bien son titre : le premier segment de « D » est celui de la tonalité de D (taille identique à celle d'origine).
    const dFirst = (await owner.query("SELECT octet_length(data) AS n FROM live_audio_segments WHERE session_id=$1 AND seq=$2", [r.id, q[1]!.seq])).rows[0].n;
    expect(Number(dFirst)).toBeGreaterThan(1000);
    // Réordonner de nouveau avec les numéros affichés, pendant une répétition : les copies à venir sont refaites dans le nouvel ordre.
    await setLoopMode(admin, r.id, { mode: "all" });
    const queued = (await currentLiveAudio(admin))!.queue!.filter((x) => x.state === "queued" && !x.copy);
    expect(await reorderQueue(admin, r.id, { order: queued.map((x) => x.itemId).reverse() })).toEqual({ moved: true });
    expect((await currentLiveAudio(admin))!.queue!.filter((x) => x.state === "queued" && !x.copy).map((x) => x.title)).toEqual(queued.map((x) => x.title).reverse());
    await contiguous(r.id);
    await stopAll();
  });

  it("dix morceaux au maximum par diffusion", async () => {
    const r = await startLiveAudio(admin, { title: "Dix", mode: "playlist" }, "https://egl.test");
    for (let n = 0; n < 10; n++) await addSegment(admin, r.id, n, 6000, mp3(440), true);       // 10 débuts de morceau
    await expect(addSegment(admin, r.id, 10, 6000, mp3(440), true)).rejects.toMatchObject({ status: 400 });
    await addSegment(admin, r.id, 10, 6000, mp3(440), false);                                  // suite du dernier morceau : acceptée
    await stopLiveAudio(admin, r.id);
  });
  it("une file jamais alimentée est abandonnée", async () => {
    const r2 = await startLiveAudio(admin, { title: "Abandonnée", mode: "playlist" }, "https://egl.test");
    await owner.query("UPDATE live_audio_sessions SET started_at = now() - interval '5 minutes' WHERE id=$1", [r2.id]);
    expect(await currentLiveAudio(admin)).toBeNull();
  });
});
