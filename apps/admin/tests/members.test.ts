import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { migrate } from "../../../database/migrate.mjs";
import { setPool } from "@/lib/db";
import { hashPassword } from "@/lib/password";
import { login, validateSession, type SessionInfo } from "@/lib/auth";
import { listMembers, listRoles, updateMember } from "@/lib/members";

const ADMIN_URL = process.env.TEST_ADMIN_URL ?? "postgres://postgres@localhost:5433/postgres";
const DB = `jctv_mem_${process.pid}`;
const url = ADMIN_URL.replace(/\/[^/]*$/, `/${DB}`);
const PW = "motdepasse-solide-1";
let owner: pg.Client, appPool: pg.Pool, A: string, B: string;
let admin: SessionInfo, lead: SessionInfo, member: SessionInfo;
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
  await owner.query("INSERT INTO permissions VALUES ('church.manage','x'),('members.manage','x'),('content.write','x')");
  for (const slug of ["eg-a", "eg-b"]) {
    const id = (await owner.query("INSERT INTO churches(slug,name) VALUES ($1,$2) RETURNING id", [slug, "Église " + slug])).rows[0].id;
    slug === "eg-a" ? (A = id) : (B = id);
    await owner.query("INSERT INTO church_settings(church_id) VALUES ($1)", [id]);
    const defs: [string, string[]][] = [["church_admin", ["church.manage", "members.manage", "content.write"]], ["lead", ["members.manage", "content.write"]], ["editor", ["content.write"]], ["member", []]];
    for (const [code, perms] of defs) {
      const rid = (await owner.query("INSERT INTO roles(church_id,code,label) VALUES ($1,$2,$2) RETURNING id", [id, code])).rows[0].id;
      for (const p of perms) await owner.query("INSERT INTO role_permissions VALUES ($1,$2,$3)", [id, rid, p]);
    }
  }
  await mkUser("admin@a.test", A, "church_admin"); await mkUser("lead@a.test", A, "lead"); await mkUser("m1@a.test", A, "member");
  await mkUser("m2@a.test", A, "member"); await mkUser("admin@b.test", B, "church_admin");
  admin = (await sess(A, "admin@a.test")).info; lead = (await sess(A, "lead@a.test")).info; member = (await sess(A, "m1@a.test")).info;
});
afterAll(async () => {
  await appPool.end(); await owner.end();
  const a = new pg.Client({ connectionString: ADMIN_URL }); await a.connect(); await a.query(`DROP DATABASE IF EXISTS ${DB}`); await a.end();
});

describe("équipe et membres", () => {
  it("liste uniquement les membres de son église, sans secret ; réservé à members.manage", async () => {
    const l = await listMembers(admin);
    expect(l.map((m: { email: string }) => m.email).sort()).toEqual(["admin@a.test", "lead@a.test", "m1@a.test", "m2@a.test"]);
    expect(Object.keys(l[0]).sort()).toEqual(["displayName", "email", "id", "joinedAt", "me", "pseudo", "role", "roleLabel", "status"]);
    expect((await listMembers(admin, "m2@")).length).toBe(1);
    expect((await listMembers(admin, "%")).length).toBe(0);                 // le joker n'est pas interprété
    await expect(listMembers(member)).rejects.toMatchObject({ status: 403 });
    expect((await listRoles(admin)).map((r) => r.code)).toContain("editor");
  });
  it("change un rôle, avec trace d'audit", async () => {
    await updateMember(admin, ids["m1@a.test"]!, { role: "editor" });
    expect((await listMembers(admin, "m1@")).at(0)).toMatchObject({ role: "editor" });
    const a = (await owner.query("SELECT metadata FROM audit_logs WHERE action='member.role_change'")).rows[0];
    expect(a.metadata).toEqual({ from: "member", to: "editor" });
    await expect(updateMember(admin, ids["m1@a.test"]!, { role: "inconnu" })).rejects.toMatchObject({ status: 400 });
    await expect(updateMember(admin, ids["m1@a.test"]!, { role: "editor", extra: 1 })).rejects.toMatchObject({ status: 400 });
  });
  it("garde-fous : jamais soi-même, jamais plus puissant que soi, jamais une autre église", async () => {
    await expect(updateMember(admin, ids["admin@a.test"]!, { status: "suspended" })).rejects.toMatchObject({ status: 403 });
    await expect(updateMember(lead, ids["m2@a.test"]!, { role: "church_admin" })).rejects.toMatchObject({ status: 403 });   // élévation de privilèges
    await expect(updateMember(lead, ids["admin@a.test"]!, { status: "suspended" })).rejects.toMatchObject({ status: 403 });
    await updateMember(lead, ids["m2@a.test"]!, { role: "editor" });                                                          // dans son périmètre
    await expect(updateMember(admin, ids["admin@b.test"]!, { status: "suspended" })).rejects.toMatchObject({ status: 404 });
    await expect(updateMember(member, ids["m2@a.test"]!, { role: "editor" })).rejects.toMatchObject({ status: 403 });
  });
  it("suspension : sessions fermées, connexion refusée ; réactivation possible", async () => {
    const s = await sess(A, "m2@a.test");
    await updateMember(admin, ids["m2@a.test"]!, { status: "suspended" });
    expect(await validateSession(A, s.token)).toBeNull();
    await expect(login(A, "m2@a.test", PW)).rejects.toMatchObject({ status: 401 });
    await updateMember(admin, ids["m2@a.test"]!, { status: "active" });
    expect((await login(A, "m2@a.test", PW)).token).toBeTruthy();
  });
});
