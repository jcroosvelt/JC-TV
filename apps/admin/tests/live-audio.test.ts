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
import { addSegment, currentLiveAudio, id3Timestamp, KEEP_SEGMENTS, playlistFor, segmentFor, startLiveAudio, stopLiveAudio } from "@/lib/live-audio";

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
