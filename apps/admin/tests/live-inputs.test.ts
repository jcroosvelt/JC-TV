import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { migrate } from "../../../database/migrate.mjs";
import { setPool } from "@/lib/db";
import { hashPassword } from "@/lib/password";
import { login, validateSession, type SessionInfo } from "@/lib/auth";
import { listMedia } from "@/lib/media";
import { createLiveInputFor, deleteLiveInputFor, getIngest, listLiveInputs, setVideoProvider, videoStatus } from "@/lib/live-inputs";
import { FakeVideoProvider, noVideoProvider } from "@/lib/video-providers";

const ADMIN_URL = process.env.TEST_ADMIN_URL ?? "postgres://postgres@localhost:5433/postgres";
const DB = `jctv_liveinput_${process.pid}`;
const url = ADMIN_URL.replace(/\/[^/]*$/, `/${DB}`);
const PW = "motdepasse-solide-1";
let owner: pg.Client, appPool: pg.Pool, A: string, B: string;
let editor: SessionInfo, admin: SessionInfo, media: SessionInfo, member: SessionInfo, adminB: SessionInfo;
let adminToken = "", memberToken = "";

async function mkUser(email: string, church: string, role: string) {
  const u = (await owner.query("INSERT INTO users(email,display_name,password_hash) VALUES ($1,$1,$2) RETURNING id", [email, await hashPassword(PW)])).rows[0].id;
  const r = (await owner.query("SELECT id FROM roles WHERE church_id=$1 AND code=$2", [church, role])).rows[0].id;
  await owner.query("INSERT INTO memberships(church_id,user_id,role_id) VALUES ($1,$2,$3)", [church, u, r]);
}
async function sess(church: string, email: string) {
  const t = (await login(church, email, PW)).token;
  return { token: t, info: (await validateSession(church, t))! };
}
const req = (path: string, token: string, init: RequestInit = {}) =>
  new Request("http://x" + path, { ...init, headers: { host: "x", "content-type": "application/json", authorization: `Bearer ${token}`, ...(init.headers ?? {}) } });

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
    const defs: [string, string[]][] = [["church_admin", ["church.manage", "members.manage", "content.write", "media.write"]], ["media", ["media.write"]], ["editor", ["content.write"]], ["member", []]];
    for (const [code, perms] of defs) {
      const rid = (await owner.query("INSERT INTO roles(church_id,code,label) VALUES ($1,$2,$2) RETURNING id", [id, code])).rows[0].id;
      for (const p of perms) await owner.query("INSERT INTO role_permissions VALUES ($1,$2,$3)", [id, rid, p]);
    }
  }
  await mkUser("admin@a.test", A, "church_admin"); await mkUser("media@a.test", A, "media");
  await mkUser("membre@a.test", A, "member"); await mkUser("editor@a.test", A, "editor"); await mkUser("admin@b.test", B, "church_admin");
  const s1 = await sess(A, "admin@a.test"); admin = s1.info; adminToken = s1.token;
  media = (await sess(A, "media@a.test")).info; editor = (await sess(A, "editor@a.test")).info;
  const s3 = await sess(A, "membre@a.test"); member = s3.info; memberToken = s3.token;
  adminB = (await sess(B, "admin@b.test")).info;
  process.env.CHURCH_SLUG = "eg-a";
});
const input = { title: "Messe de Noël", rights: "Captation propre à l'église, diffusion autorisée." };
const fake = new FakeVideoProvider();
const find = (e: unknown) => JSON.stringify(e);

afterAll(async () => { setVideoProvider(null); await appPool.end(); await owner.end(); const a = new pg.Client({ connectionString: ADMIN_URL }); await a.connect(); await a.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`); await a.end(); });

describe("entrées de direct (OBS / régie / Cloudflare Stream)", () => {
  it("sans fournisseur configuré : désactivé avec un message clair", async () => {
    setVideoProvider(noVideoProvider);
    expect(videoStatus(media)).toEqual({ configured: false, provider: "none" });
    await expect(createLiveInputFor(media, input)).rejects.toMatchObject({ status: 503 });
    expect((await listMedia(media, { all: true })).length).toBe(0);   // rien n'est créé
  });
  it("droits : seul media.write ; droits d'usage obligatoires", async () => {
    setVideoProvider(fake);
    for (const who of [member, editor]) await expect(createLiveInputFor(who, input)).rejects.toMatchObject({ status: 403 });
    await expect(createLiveInputFor(media, { ...input, rights: " " })).rejects.toMatchObject({ status: 400 });
    await expect(createLiveInputFor(media, { ...input, extra: 1 })).rejects.toMatchObject({ status: 400 });
    expect(fake.inputs.size).toBe(0);
  });
  let id = "", mediaId = "";
  it("création : entrée chez le fournisseur + direct brouillon ; clé jamais en base", async () => {
    const r = await createLiveInputFor(media, input);
    id = r.id; mediaId = r.mediaId;
    expect(r.ingest.rtmpsUrl).toMatch(/^rtmps:/); expect(r.ingest.streamKey).toBeTruthy(); expect(r.ingest.srtUrl).toMatch(/^srt:/);
    const m = (await listMedia(media, { all: true })).find((x) => x.id === mediaId)!;
    expect(m).toMatchObject({ kind: "live", status: "draft", liveStatus: "scheduled", provider: "hls" });
    expect((await listMedia(member)).length).toBe(0);   // invisible des fidèles tant que brouillon
    const dump = JSON.stringify([(await owner.query("SELECT * FROM live_inputs")).rows, (await owner.query("SELECT * FROM media_items")).rows, (await owner.query("SELECT * FROM audit_logs")).rows]);
    expect(dump).not.toContain(r.ingest.streamKey); expect(dump).not.toContain(r.ingest.srtPassphrase!);
    expect(find(await listLiveInputs(media))).not.toContain(r.ingest.streamKey);
  });
  it("la clé est relue chez le fournisseur, réservée à media.write et isolée par église", async () => {
    expect((await getIngest(media, id)).streamKey).toContain("cle-");
    await expect(getIngest(member, id)).rejects.toMatchObject({ status: 403 });
    await expect(getIngest(adminB, id)).rejects.toMatchObject({ status: 404 });
    await expect(getIngest(media, "pas-un-uuid")).rejects.toMatchObject({ status: 404 });
    expect(await listLiveInputs(adminB)).toEqual([]);
  });
  it("route HTTP : jamais de cache, membre refusé, JSON obligatoire", async () => {
    const { POST } = await import("@/app/api/admin/live-inputs/route");
    const ok = await POST(req("/api/admin/live-inputs", adminToken, { method: "POST", headers: { origin: "http://x" }, body: JSON.stringify(input) }));
    expect(ok.status).toBe(201); expect(ok.headers.get("cache-control")).toBe("no-store");
    const made = (await ok.json()).id as string;
    const refused = await POST(req("/api/admin/live-inputs", memberToken, { method: "POST", body: JSON.stringify(input) }));
    expect(refused.status).toBe(403);
    const noJson = await POST(new Request("http://x/api/admin/live-inputs", { method: "POST", headers: { host: "x", authorization: `Bearer ${adminToken}` }, body: "{}" }));
    expect(noJson.status).toBe(400);
    await deleteLiveInputFor(admin, made);
  });
  it("suppression : fournisseur nettoyé, direct archivé ; échec de base → pas d'entrée orpheline", async () => {
    const uid = [...fake.inputs.keys()][0]!;
    await deleteLiveInputFor(media, id);
    expect(fake.inputs.has(uid)).toBe(false);
    expect((await listMedia(media, { all: true })).find((x) => x.id === mediaId)).toMatchObject({ status: "archived", liveStatus: "ended" });
    expect(await listLiveInputs(media)).toEqual([]);
    await owner.query("ALTER TABLE live_inputs ADD CONSTRAINT boom CHECK (false) NOT VALID");
    const before = fake.inputs.size;
    await expect(createLiveInputFor(media, input)).rejects.toThrow();
    expect(fake.inputs.size).toBe(before);
    await owner.query("ALTER TABLE live_inputs DROP CONSTRAINT boom");
  });
});
