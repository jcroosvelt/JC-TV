import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { migrate } from "../../../database/migrate.mjs";
import { setPool } from "@/lib/db";
import { hashPassword } from "@/lib/password";
import { login, validateSession, type SessionInfo } from "@/lib/auth";
import { addMassOption, createMassIntention, deleteMassOption, listMassOptions, myMassIntentions, staffMassIntentions, updateMassIntention, updateMassOption } from "@/lib/mass-intentions";
import { resetRateLimits } from "@/lib/rate-limit";

const ADMIN_URL = process.env.TEST_ADMIN_URL ?? "postgres://postgres@localhost:5433/postgres";
const DB = `jctv_mass_${process.pid}`;
const url = ADMIN_URL.replace(/\/[^/]*$/, `/${DB}`);
const PW = "motdepasse-solide-1";
let owner: pg.Client, appPool: pg.Pool, A: string, B: string;
let pastor: SessionInfo, editor: SessionInfo, admin: SessionInfo, media: SessionInfo, member: SessionInfo, adminB: SessionInfo;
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
  await owner.query("INSERT INTO permissions VALUES ('church.manage','x'),('members.manage','x'),('content.write','x'),('media.write','x') ON CONFLICT DO NOTHING");
  for (const slug of ["eg-a", "eg-b"]) {
    const id = (await owner.query("INSERT INTO churches(slug,name) VALUES ($1,$2) RETURNING id", [slug, "Église " + slug])).rows[0].id;
    slug === "eg-a" ? (A = id) : (B = id);
    await owner.query("INSERT INTO church_settings(church_id) VALUES ($1)", [id]);
    const defs: [string, string[]][] = [["church_admin", ["church.manage", "members.manage", "content.write", "media.write", "requests.read"]], ["pastor", ["requests.read"]], ["media", ["media.write"]], ["editor", ["content.write"]], ["member", []]];
    for (const [code, perms] of defs) {
      const rid = (await owner.query("INSERT INTO roles(church_id,code,label) VALUES ($1,$2,$2) RETURNING id", [id, code])).rows[0].id;
      for (const p of perms) await owner.query("INSERT INTO role_permissions VALUES ($1,$2,$3)", [id, rid, p]);
    }
  }
  await mkUser("admin@a.test", A, "church_admin"); await mkUser("media@a.test", A, "media"); await mkUser("cure@a.test", A, "pastor");
  await mkUser("membre@a.test", A, "member"); await mkUser("editor@a.test", A, "editor"); await mkUser("admin@b.test", B, "church_admin");
  const s1 = await sess(A, "admin@a.test"); admin = s1.info; adminToken = s1.token;
  media = (await sess(A, "media@a.test")).info; pastor = (await sess(A, "cure@a.test")).info; editor = (await sess(A, "editor@a.test")).info;
  const s3 = await sess(A, "membre@a.test"); member = s3.info; memberToken = s3.token;
  adminB = (await sess(B, "admin@b.test")).info;
  process.env.CHURCH_SLUG = "eg-a";
});
afterAll(async () => { await appPool.end(); await owner.end(); const a = new pg.Client({ connectionString: ADMIN_URL }); await a.connect(); await a.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`); await a.end(); });

describe("intentions de messe (distinctes des dons)", () => {
  let typeId = "", circId = "", iid = "";
  it("options par défaut créées une fois ; modifiables ; non visibles masquées pour les fidèles", async () => {
    const o = await listMassOptions(member);
    expect(o.types.map((t: { label: string }) => t.label)).toEqual(expect.arrayContaining(["Action de grâce", "Requiem (pour un défunt)"]));
    expect(o.circumstances.map((t: { label: string }) => t.label)).toEqual(expect.arrayContaining(["Anniversaire de naissance", "Anniversaire de mariage"]));
    typeId = o.types.find((t: { label: string }) => t.label === "Action de grâce").id; circId = o.circumstances.find((t: { label: string }) => t.label === "Anniversaire de mariage").id;
    await expect(listMassOptions(member, true)).rejects.toMatchObject({ status: 403 });
    const n = (await listMassOptions(member)).types.length;
    expect((await listMassOptions(member)).types.length).toBe(n);   // pas de doublons au 2e appel
    const added = await addMassOption(pastor, { kind: "type", label: "Messe pour les malades" });
    await expect(addMassOption(pastor, { kind: "type", label: "messe pour les MALADES" })).rejects.toMatchObject({ status: 400 });
    await expect(addMassOption(member, { kind: "type", label: "x" })).rejects.toMatchObject({ status: 403 });
    expect((await listMassOptions(member)).types.length).toBe(n + 1);
    await updateMassOption(pastor, added.id, { active: false });
    expect((await listMassOptions(member)).types.length).toBe(n);
    expect((await listMassOptions(pastor, true)).types.length).toBe(n + 1);
    await deleteMassOption(pastor, added.id);
    expect((await listMassOptions(pastor, true)).types.length).toBe(n);
  });
  it("le fidèle choisit type, circonstance et précise pour qui ; validations", async () => {
    await expect(createMassIntention(member, { forWhom: "Marie", typeId: "pas-un-uuid" })).rejects.toMatchObject({ status: 400 });
    await expect(createMassIntention(member, { typeId, forWhom: "  " })).rejects.toMatchObject({ status: 400 });
    await expect(createMassIntention(member, { typeId, circumstanceId: typeId, forWhom: "Marie" })).rejects.toMatchObject({ status: 400 });   // un type n'est pas une circonstance
    await expect(createMassIntention(member, { typeId, forWhom: "Marie", preferredDate: "2020-01-01" })).rejects.toMatchObject({ status: 400 });
    await expect(createMassIntention(member, { typeId, forWhom: "Marie", extra: 1 })).rejects.toMatchObject({ status: 400 });
    const r = await createMassIntention(member, { typeId, circumstanceId: circId, forWhom: "Marie et Jean Dupont", details: "25 ans de mariage", preferredDate: "2999-05-01" });
    iid = r.id;
    expect(r).toMatchObject({ typeLabel: "Action de grâce", circumstanceLabel: "Anniversaire de mariage", status: "new", forWhom: "Marie et Jean Dupont" });
    expect((await myMassIntentions(member)).length).toBe(1);
    expect((await myMassIntentions(editor)).length).toBe(0);
    const dump = JSON.stringify((await owner.query("SELECT * FROM audit_logs")).rows);
    expect(dump).not.toContain("Dupont");
  });
  it("confidentiel : seul requests.read voit toutes les intentions, isolation par église", async () => {
    await expect(staffMassIntentions(member)).rejects.toMatchObject({ status: 403 });
    await expect(staffMassIntentions(editor)).rejects.toMatchObject({ status: 403 });
    const l = await staffMassIntentions(pastor);
    expect(l).toHaveLength(1); expect(l[0].displayName).toBeTruthy();
    expect(await staffMassIntentions(adminB)).toEqual([]);
    await expect(updateMassIntention(adminB, iid, { status: "scheduled" })).rejects.toMatchObject({ status: 404 });
  });
  it("le personnel planifie et répond ; l'historique garde les libellés même si l'option est supprimée", async () => {
    await expect(updateMassIntention(member, iid, { status: "scheduled" })).rejects.toMatchObject({ status: 403 });
    await expect(updateMassIntention(pastor, iid, { status: "inconnu" })).rejects.toMatchObject({ status: 400 });
    const u = await updateMassIntention(pastor, iid, { status: "scheduled", scheduledDate: "2999-05-02", response: "Messe de 7 h." });
    expect(u).toMatchObject({ status: "scheduled", scheduledDate: "2999-05-02" });
    await deleteMassOption(pastor, typeId);
    expect((await myMassIntentions(member))[0]).toMatchObject({ typeLabel: "Action de grâce", status: "scheduled", response: "Messe de 7 h." });
    await expect(createMassIntention(member, { typeId, forWhom: "X" })).rejects.toMatchObject({ status: 400 });
  });
  it("limite : 10 demandes par heure et par fidèle", async () => {
    resetRateLimits();
    const t = (await listMassOptions(member)).types[0].id;
    for (let i = 0; i < 10; i++) await createMassIntention(member, { typeId: t, forWhom: `P${i}` });
    await expect(createMassIntention(member, { typeId: t, forWhom: "P11" })).rejects.toMatchObject({ status: 429 });
  });
});
