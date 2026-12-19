import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { migrate } from "../../../database/migrate.mjs";
import { setPool } from "@/lib/db";
import { hashPassword } from "@/lib/password";
import { login, validateSession, type SessionInfo } from "@/lib/auth";
import { createLibraryPrayer, deleteLibraryPrayer, importLibraryPrayers, listLibraryPrayers, parsePrayerImport, updateLibraryPrayer } from "@/lib/prayers";
import { POST as createRoute } from "@/app/api/prayers/route";

const ADMIN_URL = process.env.TEST_ADMIN_URL ?? "postgres://postgres@localhost:5433/postgres";
const DB = `jctv_prayers_${process.pid}`;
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

describe("bibliothèque de prières", () => {
  let id = "";
  it("l'import découpe par « # Titre » et « ## Catégorie », en conservant l'ordre", () => {
    const r = parsePrayerImport("## Mariales\n# Prière A\nLigne 1\nLigne 2\n\n# Prière B\nTexte B\n## Autres\n# Vide\n\n# Prière C\nTexte C", "Défaut");
    expect(r.map((x) => [x.title, x.category, x.sortOrder])).toEqual([["Prière A", "Mariales", 0], ["Prière B", "Mariales", 10], ["Prière C", "Autres", 20]]);
    expect(r[0]?.body).toBe("Ligne 1\nLigne 2");
  });
  it("l'administration crée, modifie, masque ; les membres ne voient que le publié", async () => {
    const p = await createLibraryPrayer(admin, { title: "Prière test", category: "Essentielles", body: "Texte saisi par l'église." });
    id = p.id; expect(p.status).toBe("published");
    await createLibraryPrayer(media, { title: "Brouillon", body: "À relire.", status: "draft" });
    expect((await listLibraryPrayers(member)).map((x) => x.title)).toEqual(["Prière test"]);
    expect((await listLibraryPrayers(member, { all: true })).length).toBe(1);          // all ignoré sans content.write
    expect((await listLibraryPrayers(admin, { all: true })).length).toBe(2);
    await updateLibraryPrayer(admin, id, { status: "draft" });
    expect((await listLibraryPrayers(member)).length).toBe(0);
    await updateLibraryPrayer(admin, id, { status: "published", title: "Prière modifiée" });
    expect((await listLibraryPrayers(member))[0]?.title).toBe("Prière modifiée");
  });
  it("refus sans permission, validation, introuvable", async () => {
    await expect(createLibraryPrayer(member, { title: "x", body: "y" })).rejects.toMatchObject({ status: 403 });
    await expect(createLibraryPrayer(admin, { title: "", body: "y" })).rejects.toMatchObject({ status: 400 });
    await expect(createLibraryPrayer(admin, { title: "x", body: "y", extra: 1 })).rejects.toMatchObject({ status: 400 });
    await expect(updateLibraryPrayer(admin, "pas-un-uuid", { title: "x" })).rejects.toMatchObject({ status: 404 });
    await expect(deleteLibraryPrayer(member, id)).rejects.toMatchObject({ status: 403 });
    expect((await createRoute(req("/api/prayers", memberToken, { method: "POST", body: JSON.stringify({ title: "a", body: "b" }) }))).status).toBe(403);
    expect((await createRoute(req("/api/prayers", adminToken, { method: "POST", body: JSON.stringify({ title: "a", body: "b" }) }))).status).toBe(201);
  });
  it("import en masse, isolation entre églises, suppression", async () => {
    expect(await importLibraryPrayers(admin, { text: "# Un\nTexte un\n# Deux\nTexte deux", category: "Importées" })).toEqual({ imported: 2 });
    await expect(importLibraryPrayers(admin, { text: "pas de titre" })).rejects.toMatchObject({ status: 400 });
    await expect(importLibraryPrayers(member, { text: "# a\nb" })).rejects.toMatchObject({ status: 403 });
    expect((await listLibraryPrayers(adminB, { all: true })).length).toBe(0);
    await expect(updateLibraryPrayer(adminB, id, { title: "pirate" })).rejects.toMatchObject({ status: 404 });
    await deleteLibraryPrayer(admin, id);
    expect((await listLibraryPrayers(admin, { all: true })).some((x) => x.id === id)).toBe(false);
  });
});
