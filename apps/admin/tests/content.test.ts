import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { migrate } from "../../../database/migrate.mjs";
import { setPool } from "@/lib/db";
import { hashPassword } from "@/lib/password";
import { login, validateSession, type SessionInfo } from "@/lib/auth";
import { publicConfig, updateSettings } from "@/lib/settings";
import { createAnnouncement, listAnnouncements, updateAnnouncement } from "@/lib/announcements";
import { GET as configRoute } from "@/app/api/config/route";
import { GET as listRoute, POST as createRoute } from "@/app/api/announcements/route";

const ADMIN_URL = process.env.TEST_ADMIN_URL ?? "postgres://postgres@localhost:5433/postgres";
const DB = `jctv_content_${process.pid}`;
const url = ADMIN_URL.replace(/\/[^/]*$/, `/${DB}`);
const PW = "motdepasse-solide-1";
let owner: pg.Client, appPool: pg.Pool, A: string, B: string;
let admin: SessionInfo, media: SessionInfo, member: SessionInfo, adminB: SessionInfo;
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
  await owner.query("INSERT INTO permissions VALUES ('church.manage','x'),('members.manage','x'),('content.write','x')");
  for (const slug of ["eg-a", "eg-b"]) {
    const id = (await owner.query("INSERT INTO churches(slug,name) VALUES ($1,$2) RETURNING id", [slug, "Église " + slug])).rows[0].id;
    slug === "eg-a" ? (A = id) : (B = id);
    await owner.query("INSERT INTO church_settings(church_id) VALUES ($1)", [id]);
    const defs: [string, string[]][] = [["church_admin", ["church.manage", "members.manage", "content.write"]], ["media", ["content.write"]], ["member", []]];
    for (const [code, perms] of defs) {
      const rid = (await owner.query("INSERT INTO roles(church_id,code,label) VALUES ($1,$2,$2) RETURNING id", [id, code])).rows[0].id;
      for (const p of perms) await owner.query("INSERT INTO role_permissions VALUES ($1,$2,$3)", [id, rid, p]);
    }
  }
  await mkUser("admin@a.test", A, "church_admin"); await mkUser("media@a.test", A, "media");
  await mkUser("membre@a.test", A, "member"); await mkUser("admin@b.test", B, "church_admin");
  const s1 = await sess(A, "admin@a.test"); admin = s1.info; adminToken = s1.token;
  media = (await sess(A, "media@a.test")).info;
  const s3 = await sess(A, "membre@a.test"); member = s3.info; memberToken = s3.token;
  adminB = (await sess(B, "admin@b.test")).info;
  process.env.CHURCH_SLUG = "eg-a";
});
afterAll(async () => {
  await appPool.end(); await owner.end();
  const a = new pg.Client({ connectionString: ADMIN_URL }); await a.connect();
  await a.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`); await a.end();
});

describe("configuration de l'église", () => {
  it("/api/config est publique et ne contient pas de donnée privée", async () => {
    const res = await configRoute(new Request("http://x/api/config"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.name).toBe("Église eg-a");
    expect(Object.keys(body).sort()).toEqual(["contact", "enabledModules", "languages", "name", "registrationOpen", "shortName", "theme", "timezone"]);
  });
  it("l'administrateur modifie thème, langues et modules", async () => {
    const cfg = await updateSettings(admin, { theme: { primary: "#0B3D91", secondary: "#D4A017", mode: "light" }, languages: ["fr", "ht"], enabledModules: ["home", "live", "prayer"] });
    expect(cfg.theme.primary).toBe("#0B3D91"); expect(cfg.languages).toEqual(["fr", "ht"]);
    expect((await publicConfig(A)).enabledModules).toEqual(["home", "live", "prayer"]);
  });
  it("une mise à jour partielle ne supprime pas le reste", async () => {
    await updateSettings(admin, { contact: { phone: "+509 0000 0000" } });
    const cfg = await publicConfig(A);
    expect(cfg.contact.phone).toBe("+509 0000 0000"); expect(cfg.theme.primary).toBe("#0B3D91");
  });
  it("valide les entrées (couleur, module inconnu, http, champs inconnus)", async () => {
    await expect(updateSettings(admin, { theme: { primary: "rouge", secondary: "#000000" } })).rejects.toMatchObject({ status: 400 });
    await expect(updateSettings(admin, { enabledModules: ["pirate"] })).rejects.toMatchObject({ status: 400 });
    await expect(updateSettings(admin, { theme: { primary: "#000000", secondary: "#000000", logoUrl: "http://x.test/l.png" } })).rejects.toMatchObject({ status: 400 });
    await expect(updateSettings(admin, { is_admin: true })).rejects.toMatchObject({ status: 400 });
  });
  it("seul church.manage peut modifier les réglages", async () => {
    await expect(updateSettings(media, { name: "Piraté" })).rejects.toMatchObject({ status: 403 });
    await expect(updateSettings(member, { name: "Piraté" })).rejects.toMatchObject({ status: 403 });
  });
  it("les réglages d'une église n'affectent pas l'autre", async () => {
    await updateSettings(adminB, { name: "Église B renommée", languages: ["en"] });
    expect((await publicConfig(A)).name).toBe("Église eg-a");
    expect((await publicConfig(A)).languages).toEqual(["fr", "ht"]);
  });
});

describe("annonces", () => {
  let draftId = "", pubId = "";
  it("un rôle média crée un brouillon ; un membre ne peut pas créer", async () => {
    const d = await createAnnouncement(media, { title: "Brouillon", body: "À venir" });
    draftId = d.id; expect(d.status).toBe("draft"); expect(d.publishedAt).toBeNull();
    await expect(createAnnouncement(member, { title: "x" })).rejects.toMatchObject({ status: 403 });
  });
  it("les membres ne voient que le publié ; les éditeurs voient tout avec all=1", async () => {
    const p = await createAnnouncement(admin, { title: "Culte dimanche", status: "published", urgent: true });
    pubId = p.id; expect(p.publishedAt).not.toBeNull();
    expect((await listAnnouncements(member)).map((x) => x.title)).toEqual(["Culte dimanche"]);
    expect((await listAnnouncements(member, { all: true })).length).toBe(1);   // all ignoré sans permission
    expect((await listAnnouncements(media, { all: true })).length).toBe(2);
  });
  it("publier un brouillon fixe la date ; archiver le retire de la liste des membres", async () => {
    const u = await updateAnnouncement(media, draftId, { status: "published" });
    expect(u.publishedAt).not.toBeNull();
    await updateAnnouncement(media, draftId, { status: "archived" });
    expect((await listAnnouncements(member)).map((x) => x.id)).toEqual([pubId]);
  });
  it("valide les entrées (titre vide, statut inconnu, champs inconnus, id invalide)", async () => {
    await expect(createAnnouncement(admin, { title: "  " })).rejects.toMatchObject({ status: 400 });
    await expect(createAnnouncement(admin, { title: "x", status: "zzz" })).rejects.toMatchObject({ status: 400 });
    await expect(createAnnouncement(admin, { title: "x", church_id: B })).rejects.toMatchObject({ status: 400 });
    await expect(updateAnnouncement(admin, "pas-un-uuid", { title: "x" })).rejects.toMatchObject({ status: 404 });
  });
  it("une annonce de l'église A est invisible et intouchable depuis l'église B", async () => {
    expect(await listAnnouncements(adminB, { all: true })).toEqual([]);
    await expect(updateAnnouncement(adminB, pubId, { title: "Piraté" })).rejects.toMatchObject({ status: 404 });
    const r = await owner.query("SELECT title FROM announcements WHERE id=$1", [pubId]);
    expect(r.rows[0].title).toBe("Culte dimanche");
  });
  it("routes HTTP : liste exige une session, création exige content.write", async () => {
    expect((await listRoute(new Request("http://x/api/announcements"))).status).toBe(401);
    expect((await listRoute(req("/api/announcements", memberToken))).status).toBe(200);
    const body = JSON.stringify({ title: "Via HTTP", status: "published" });
    expect((await createRoute(req("/api/announcements", memberToken, { method: "POST", body }))).status).toBe(403);
    expect((await createRoute(req("/api/announcements", adminToken, { method: "POST", body }))).status).toBe(201);
  });
});
