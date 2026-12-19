import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import pg from "pg";
import { migrate } from "../../../database/migrate.mjs";
import { setPool } from "@/lib/db";
import { hashPassword } from "@/lib/password";
import { login, validateSession, type SessionInfo } from "@/lib/auth";
import { dismissResetRequest, issueResetLink, listResetRequests, requestPasswordReset, resetPasswordWithToken } from "@/lib/password-reset";
import { resetRateLimits } from "@/lib/rate-limit";

const ADMIN_URL = process.env.TEST_ADMIN_URL ?? "postgres://postgres@localhost:5433/postgres";
const DB = `jctv_pwr_${process.pid}`;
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


beforeEach(() => resetRateLimits());

describe("mot de passe oublié : demande à l'administrateur puis lien à usage unique", () => {
  it("la demande ne révèle jamais si le compte existe, ne crée pas de doublon, est limitée par e-mail", async () => {
    await requestPasswordReset(A, "inconnu@a.test");
    await requestPasswordReset(A, "admin@b.test");                          // compte d'une autre église : ignoré
    expect((await owner.query("SELECT count(*)::int n FROM password_reset_requests")).rows[0].n).toBe(0);
    await requestPasswordReset(A, " M1@a.test ");
    await requestPasswordReset(A, "m1@a.test");
    const l = await listResetRequests(admin);
    expect(l).toHaveLength(1); expect(l[0]).toMatchObject({ email: "m1@a.test", status: "pending" });
    await expect(requestPasswordReset(A, "pas-un-email")).rejects.toMatchObject({ status: 400 });
    await expect(listResetRequests(member)).rejects.toMatchObject({ status: 403 });
  });
  it("lien généré : jeton jamais stocké en clair, usage unique, change le mot de passe, ferme les sessions", async () => {
    const old = await sess(A, "m1@a.test");
    const req = (await listResetRequests(admin))[0]!;
    const { token } = await issueResetLink(admin, { requestId: req.id });
    expect((await owner.query("SELECT token_hash FROM password_reset_requests WHERE id=$1", [req.id])).rows[0].token_hash).not.toContain(token);
    await expect(resetPasswordWithToken(A, token, "court")).rejects.toMatchObject({ status: 400 });
    await expect(resetPasswordWithToken(A, "x".repeat(43), "nouveau-mot-de-passe-1")).rejects.toMatchObject({ status: 404 });
    await resetPasswordWithToken(A, token, "nouveau-mot-de-passe-1");
    expect(await validateSession(A, old.token)).toBeNull();
    await expect(login(A, "m1@a.test", PW)).rejects.toMatchObject({ status: 401 });
    expect((await login(A, "m1@a.test", "nouveau-mot-de-passe-1")).token).toBeTruthy();
    await expect(resetPasswordWithToken(A, token, "encore-un-autre-mot-1")).rejects.toMatchObject({ status: 404 });   // usage unique
    expect((await listResetRequests(admin))).toHaveLength(0);
  });
  it("lien expiré refusé ; un nouveau lien annule le précédent ; verrouillage de connexion levé", async () => {
    const t1 = (await issueResetLink(admin, { userId: ids["m2@a.test"]! })).token;
    const t2 = (await issueResetLink(admin, { userId: ids["m2@a.test"]! })).token;
    await expect(resetPasswordWithToken(A, t1, "nouveau-mot-de-passe-2")).rejects.toMatchObject({ status: 404 });
    for (let i = 0; i < 5; i++) await login(A, "m2@a.test", "faux-mot-de-passe").catch(() => null);
    await expect(login(A, "m2@a.test", PW)).rejects.toMatchObject({ status: 429 });
    await owner.query("UPDATE password_reset_requests SET expires_at = now() - interval '1 minute' WHERE status='issued'");
    await expect(resetPasswordWithToken(A, t2, "nouveau-mot-de-passe-2")).rejects.toMatchObject({ status: 404 });
    const t3 = (await issueResetLink(admin, { userId: ids["m2@a.test"]! })).token;
    await resetPasswordWithToken(A, t3, "nouveau-mot-de-passe-2");
    expect((await login(A, "m2@a.test", "nouveau-mot-de-passe-2")).token).toBeTruthy();
  });
  it("garde-fous : pas pour soi, pas pour un compte plus puissant, pas d'autre église ; classement sans suite", async () => {
    await expect(issueResetLink(admin, { userId: ids["admin@a.test"]! })).rejects.toMatchObject({ status: 403 });
    await expect(issueResetLink(lead, { userId: ids["admin@a.test"]! })).rejects.toMatchObject({ status: 403 });   // prise de contrôle d'un administrateur
    await expect(issueResetLink(admin, { userId: ids["admin@b.test"]! })).rejects.toMatchObject({ status: 404 });
    await expect(issueResetLink(member, { userId: ids["m2@a.test"]! })).rejects.toMatchObject({ status: 403 });
    await expect(issueResetLink(admin, { userId: ids["m2@a.test"]!, requestId: ids["m2@a.test"]! })).rejects.toMatchObject({ status: 400 });
    await requestPasswordReset(A, "m2@a.test");
    const r = (await listResetRequests(admin))[0]!;
    await dismissResetRequest(admin, r.id);
    await expect(dismissResetRequest(admin, r.id)).rejects.toMatchObject({ status: 404 });
    await expect(issueResetLink(admin, { requestId: r.id })).rejects.toMatchObject({ status: 404 });
  });
});
