import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { migrate } from "../../../database/migrate.mjs";
import { setPool } from "@/lib/db";
import { hashPassword } from "@/lib/password";
import { login, validateSession, type SessionInfo } from "@/lib/auth";
import { createMedia, listMedia, updateMedia } from "@/lib/media";
import { classifyYoutubePage, refreshYoutubeLives, setYoutubeFetch, LIVE_END_CONFIRMATIONS } from "@/lib/youtube-live";

const ADMIN_URL = process.env.TEST_ADMIN_URL ?? "postgres://postgres@localhost:5433/postgres";
const DB = `jctv_ytl_${process.pid}`;
const url = ADMIN_URL.replace(/\/[^/]*$/, `/${DB}`);
const PW = "motdepasse-solide-1";
let owner: pg.Client, appPool: pg.Pool, A: string, admin: SessionInfo, member: SessionInfo;

const LIVE_PAGE = '<html>..."liveBroadcastDetails":{"isLiveNow":true,"startTimestamp":"2030-01-01T10:00:00+00:00"}...</html>';
const ENDED_PAGE = '<html>..."liveBroadcastDetails":{"isLiveNow":false,"startTimestamp":"2030-01-01T10:00:00+00:00","endTimestamp":"2030-01-01T11:30:00+00:00"}...</html>';
const UPCOMING_PAGE = '<html>..."isUpcoming":true,"liveBroadcastDetails":{"isLiveNow":false,"startTimestamp":"2030-01-02T10:00:00+00:00"}...</html>';

beforeAll(async () => {
  const a = new pg.Client({ connectionString: ADMIN_URL }); await a.connect();
  await a.query(`CREATE DATABASE ${DB}`); await a.end();
  await migrate(url);
  owner = new pg.Client({ connectionString: url }); await owner.connect();
  appPool = new pg.Pool({ connectionString: url, max: 4 }); setPool(appPool);
  await owner.query("INSERT INTO permissions VALUES ('media.write','x')");
  A = (await owner.query("INSERT INTO churches(slug,name) VALUES ('eg-a','Église A') RETURNING id")).rows[0].id;
  await owner.query("INSERT INTO church_settings(church_id) VALUES ($1)", [A]);
  for (const [code, perms] of [["church_admin", ["media.write"]], ["member", []]] as [string, string[]][]) {
    const rid = (await owner.query("INSERT INTO roles(church_id,code,label) VALUES ($1,$2,$2) RETURNING id", [A, code])).rows[0].id;
    for (const p of perms) await owner.query("INSERT INTO role_permissions VALUES ($1,$2,$3)", [A, rid, p]);
  }
  for (const [email, role] of [["admin@a.test", "church_admin"], ["m@a.test", "member"]]) {
    const u = (await owner.query("INSERT INTO users(email,display_name,password_hash) VALUES ($1,$1,$2) RETURNING id", [email, await hashPassword(PW)])).rows[0].id;
    await owner.query("INSERT INTO memberships(church_id,user_id,role_id) SELECT $1,$2,id FROM roles WHERE church_id=$1 AND code=$3", [A, u, role]);
  }
  const s = async (e: string) => (await validateSession(A, (await login(A, e, PW)).token))!;
  admin = await s("admin@a.test"); member = await s("m@a.test");
});
afterAll(async () => {
  setYoutubeFetch(undefined);
  await appPool.end(); await owner.end();
  const a = new pg.Client({ connectionString: ADMIN_URL }); await a.connect(); await a.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`); await a.end();
});

describe("lecture de la page YouTube", () => {
  it("distingue direct en cours, terminé et inconnu (à venir, page inattendue)", () => {
    expect(classifyYoutubePage(LIVE_PAGE)).toBe("live");
    expect(classifyYoutubePage(ENDED_PAGE)).toBe("ended");
    expect(classifyYoutubePage(UPCOMING_PAGE)).toBe("unknown");
    expect(classifyYoutubePage("<html>Avant de continuer sur YouTube (consentement)</html>")).toBe("unknown");
    expect(classifyYoutubePage("")).toBe("unknown");
  });
});

describe("fin automatique d'un direct YouTube", () => {
  const mk = (id: string, title: string) => createMedia(admin, { kind: "live", mediaType: "video", title, playbackUrl: `https://www.youtube.com/watch?v=${id}`, rights: "Direct de l'église", liveStatus: "live", status: "published" });
  const mkRow = async (id: string, title: string) => (await mk(id, title)).id as string;
  const state = async (id: string) => (await owner.query("SELECT live_status, live_end_checks FROM media_items WHERE id=$1", [id])).rows[0];
  const reset = () => owner.query("UPDATE media_items SET live_checked_at = NULL");   // permet de revérifier tout de suite

  it("ne ferme le direct qu'après plusieurs constats de fin d'affilée ; une page illisible ou un direct en cours remet à zéro", async () => {
    const id = await mkRow("aaaaaaaaaaa", "Messe");
    let page = ENDED_PAGE; let calls = 0;
    setYoutubeFetch(async () => { calls++; return new Response(page, { status: 200 }); });
    await reset(); expect(await refreshYoutubeLives(A)).toBe(0);
    expect(await state(id)).toMatchObject({ live_status: "live", live_end_checks: 1 });
    await reset(); await refreshYoutubeLives(A);
    expect(await state(id)).toMatchObject({ live_status: "live", live_end_checks: 2 });
    page = LIVE_PAGE; await reset(); await refreshYoutubeLives(A);                                 // le direct a repris (coupure courte) : retour à zéro
    expect(await state(id)).toMatchObject({ live_status: "live", live_end_checks: 0 });
    page = ENDED_PAGE;
    for (let i = 0; i < LIVE_END_CONFIRMATIONS - 1; i++) { await reset(); await refreshYoutubeLives(A); }
    expect((await state(id)).live_status).toBe("live");
    await reset(); expect(await refreshYoutubeLives(A)).toBe(1);
    expect(await state(id)).toMatchObject({ live_status: "ended" });
    expect((await owner.query("SELECT count(*)::int n FROM audit_logs WHERE action='media.live_ended_auto' AND entity_id=$1", [id])).rows[0].n).toBe(1);
    const before = calls; await reset(); await refreshYoutubeLives(A); expect(calls).toBe(before);   // plus « en cours » : plus jamais interrogé
  });

  it("au plus une vérification par minute et par direct ; erreurs réseau et refus de YouTube ne ferment rien", async () => {
    const id = await mkRow("bbbbbbbbbbb", "Chapelet");
    let calls = 0, mode: "ended" | "403" | "throw" = "403";
    setYoutubeFetch(async () => { calls++; if (mode === "throw") throw new Error("réseau"); return mode === "403" ? new Response("no", { status: 403 }) : new Response(ENDED_PAGE); });
    await reset(); await refreshYoutubeLives(A); await refreshYoutubeLives(A); await refreshYoutubeLives(A);
    expect(calls).toBe(1);                                                                          // les deux autres appels tombent dans la même minute
    mode = "throw";
    for (let i = 0; i < 5; i++) { await reset(); await refreshYoutubeLives(A); }
    expect(await state(id)).toMatchObject({ live_status: "live", live_end_checks: 0 });
    mode = "ended"; await reset(); await refreshYoutubeLives(A);
    expect((await state(id)).live_end_checks).toBe(1);
    await updateMedia(admin, id, { liveStatus: "live" });                                           // l'administrateur remet « en direct » : compteur à zéro
    expect((await state(id)).live_end_checks).toBe(0);
  });

  it("ne touche ni les directs programmés, ni ceux qui ne sont pas YouTube ; la liste des médias déclenche la vérification", async () => {
    const sched = (await createMedia(admin, { kind: "live", mediaType: "video", title: "À venir", playbackUrl: "https://www.youtube.com/watch?v=ccccccccccc", rights: "Direct de l'église", liveStatus: "scheduled", status: "published" })).id as string;
    const hls = (await createMedia(admin, { kind: "live", mediaType: "video", title: "Autre", playbackUrl: "https://flux.example/index.m3u8", rights: "Direct de l'église", liveStatus: "live", status: "published" })).id as string;
    const yt = await mkRow("ddddddddddd", "Vêpres");
    const seen: string[] = [];
    setYoutubeFetch(async (u) => { seen.push(u); return new Response(ENDED_PAGE); });
    await reset();
    for (let i = 0; i < LIVE_END_CONFIRMATIONS; i++) { await reset(); await listMedia(member, { kind: "live" }); }
    expect((await state(yt)).live_status).toBe("ended");
    expect((await state(sched)).live_status).toBe("scheduled");
    expect((await state(hls)).live_status).toBe("live");
    expect(seen).toContain("https://www.youtube.com/watch?v=ddddddddddd");
    expect(seen.some((u) => u.includes("ccccccccccc") || u.includes("flux.example"))).toBe(false);   // ni le direct programmé, ni le flux hors YouTube
    const lives = await listMedia(member, { kind: "live" });
    expect(lives.find((x) => x.id === yt)!.liveStatus).toBe("ended");
  });
});
