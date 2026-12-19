import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { migrate } from "../../../database/migrate.mjs";
import { setPool } from "@/lib/db";
import { hashPassword } from "@/lib/password";
import { login, validateSession, type SessionInfo } from "@/lib/auth";
import { createMedia, listMedia, updateMedia } from "@/lib/media";

const ADMIN_URL = process.env.TEST_ADMIN_URL ?? "postgres://postgres@localhost:5433/postgres";
const DB = `jctv_media_${process.pid}`;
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
const base = { title: "Enseignement du dimanche", playbackUrl: "https://cdn.example.org/v/abc/manifest.m3u8", rights: "Enregistrement propre à l'église, diffusion autorisée par le pasteur." };
let tid = "", lid = "";

describe("médias", () => {
  it("seul media.write gère les médias (content.write seul et membre refusés)", async () => {
    await expect(createMedia(member, { ...base, kind: "teaching" })).rejects.toMatchObject({ status: 403 });
    await expect(createMedia(editor, { ...base, kind: "teaching" })).rejects.toMatchObject({ status: 403 });
    const m = await createMedia(media, { ...base, kind: "teaching", speaker: "Pasteur Jean" });
    tid = m.id; expect(m.status).toBe("draft"); expect(m.liveStatus).toBeNull(); expect(m.mediaType).toBe("video");
  });
  it("les droits d'usage sont obligatoires", async () => {
    await expect(createMedia(media, { ...base, kind: "teaching", rights: "   " })).rejects.toMatchObject({ status: 400 });
    const { rights: _r, ...noRights } = base; void _r;
    await expect(createMedia(media, { ...noRights, kind: "teaching" })).rejects.toMatchObject({ status: 400 });
    await expect(updateMedia(media, tid, { rights: "" })).rejects.toMatchObject({ status: 400 });
  });
  it("seules les adresses https sont acceptées (pas de http, javascript:, espace)", async () => {
    for (const u of ["http://x.org/a.mp4", "javascript:alert(1)", "https://x.org/a b", "ftp://x.org/a", "//x.org/a"])
      await expect(createMedia(media, { ...base, kind: "teaching", playbackUrl: u })).rejects.toMatchObject({ status: 400 });
    await expect(createMedia(media, { ...base, kind: "teaching", thumbnailUrl: "http://x.org/i.png" })).rejects.toMatchObject({ status: 400 });
  });
  it("liens YouTube : normalisés, provider youtube, faux liens refusés", async () => {
    const id = "dQw4w9WgXcQ"; const made: string[] = [];
    for (const u of [`https://youtu.be/${id}?t=5`, `https://m.youtube.com/watch?v=${id}&feature=share`, `https://www.youtube.com/live/${id}?si=x`, `https://www.youtube.com/embed/${id}`]) {
      const m = await createMedia(media, { ...base, kind: "live", liveStatus: "scheduled", playbackUrl: u });
      made.push(m.id); expect(m.playbackUrl).toBe(`https://www.youtube.com/watch?v=${id}`); expect(m.provider).toBe("youtube");
    }
    for (const u of ["https://www.youtube.com/", "https://www.youtube.com/watch?v=court", "https://youtu.be/", "https://www.youtube.com/@chaine"])
      await expect(createMedia(media, { ...base, kind: "live", liveStatus: "scheduled", playbackUrl: u })).rejects.toMatchObject({ status: 400 });
    const x = await createMedia(media, { ...base, kind: "teaching", playbackUrl: "https://notyoutube.com/watch?v=dQw4w9WgXcQ" });
    made.push(x.id); expect(x.provider).toBe("hls"); expect(x.playbackUrl).toContain("notyoutube.com");
    const y = await updateMedia(media, x.id, { playbackUrl: `https://youtu.be/${id}` });
    expect(y.provider).toBe("youtube");
    await owner.query("DELETE FROM media_items WHERE id = ANY($1::uuid[])", [made]);   // ne pas fausser les autres tests
  });
  it("l'état de direct n'existe que pour un direct", async () => {
    await expect(createMedia(media, { ...base, kind: "live" })).rejects.toMatchObject({ status: 400 });
    await expect(createMedia(media, { ...base, kind: "teaching", liveStatus: "live" })).rejects.toMatchObject({ status: 400 });
    await expect(updateMedia(media, tid, { liveStatus: "live" })).rejects.toMatchObject({ status: 400 });
    await expect(owner.query("INSERT INTO media_items(church_id,kind,title,playback_url,rights) VALUES ($1,'live','x','https://x.org/a','r')", [A])).rejects.toThrow();
  });
  it("direct : planifié puis en cours ; les membres ne voient que le publié, direct en tête", async () => {
    const l = await createMedia(media, { ...base, kind: "live", title: "Culte en direct", liveStatus: "scheduled", scheduledAt: new Date(Date.now() + 3600e3).toISOString(), status: "published" });
    lid = l.id; expect(l.publishedAt).not.toBeNull();
    expect((await listMedia(member)).map((x: { title: string }) => x.title)).toEqual(["Culte en direct"]);   // l'enseignement est encore brouillon
    await updateMedia(media, tid, { status: "published" });
    await updateMedia(media, lid, { liveStatus: "live" });
    const list = await listMedia(member);
    expect(list.map((x: { title: string }) => x.title)).toEqual(["Culte en direct", "Enseignement du dimanche"]);
    expect(list[0].liveStatus).toBe("live");
    expect((await listMedia(member, { kind: "teaching" })).length).toBe(1);
    await expect(listMedia(member, { kind: "nimporte" })).rejects.toMatchObject({ status: 400 });
  });
  it("brouillons et archives cachés aux membres ; all ignoré sans permission", async () => {
    const r = await createMedia(media, { ...base, kind: "radio", title: "Radio", mediaType: "audio" });
    expect((await listMedia(member, { all: true })).length).toBe(2);
    expect((await listMedia(media, { all: true })).length).toBe(3);
    await updateMedia(media, r.id, { status: "archived" });
    expect((await listMedia(member)).length).toBe(2);
  });
  it("modification partielle : le reste est conservé ; vignette effaçable", async () => {
    const u = await updateMedia(media, tid, { thumbnailUrl: "https://cdn.example.org/i.png", title: "Titre modifié" });
    expect(u.title).toBe("Titre modifié"); expect(u.rights).toBe(base.rights); expect(u.speaker).toBe("Pasteur Jean");
    expect((await updateMedia(media, tid, { thumbnailUrl: null })).thumbnailUrl).toBeNull();
    await expect(updateMedia(media, tid, { kind: "live" })).rejects.toMatchObject({ status: 400 });
  });
  it("isolation entre églises", async () => {
    expect(await listMedia(adminB, { all: true })).toEqual([]);
    await expect(updateMedia(adminB, tid, { title: "piraté" })).rejects.toMatchObject({ status: 404 });
  });
  it("aucune colonne ne peut stocker de clé de diffusion (pas de champ secret exposé)", async () => {
    const cols = (await owner.query("SELECT column_name FROM information_schema.columns WHERE table_name='media_items'")).rows.map((r) => r.column_name);
    expect(cols.filter((c: string) => /key|secret|token|stream_key/i.test(c))).toEqual([]);
  });
});
