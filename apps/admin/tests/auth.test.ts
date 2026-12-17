import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { migrate } from "../../../database/migrate.mjs";
import { setPool } from "@/lib/db";
import { hashPassword } from "@/lib/password";
import { AuthError, login, validateSession, logout, createInvitation, acceptInvitation, MAX_FAILED_LOGINS } from "@/lib/auth";
import { POST as loginRoute } from "@/app/api/auth/login/route";
import { GET as meRoute } from "@/app/api/auth/me/route";
import { POST as inviteRoute } from "@/app/api/invitations/route";

const ADMIN_URL = process.env.TEST_ADMIN_URL ?? "postgres://postgres@localhost:5433/postgres";
const DB = `jctv_auth_${process.pid}`;
const url = ADMIN_URL.replace(/\/[^/]*$/, `/${DB}`);
const PW = "motdepasse-solide-1";
let owner: pg.Client, appPool: pg.Pool, A: string, B: string;

async function mkUser(email: string, church: string, roleCode: string, pw = PW) {
  const u = (await owner.query("INSERT INTO users(email,display_name,password_hash) VALUES ($1,$1,$2) RETURNING id", [email, await hashPassword(pw)])).rows[0].id;
  const r = (await owner.query("SELECT id FROM roles WHERE church_id=$1 AND code=$2", [church, roleCode])).rows[0].id;
  await owner.query("INSERT INTO memberships(church_id,user_id,role_id) VALUES ($1,$2,$3)", [church, u, r]);
  return u as string;
}
const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request("http://x" + path, { method: "POST", headers: { "content-type": "application/json", host: "x", ...headers }, body: JSON.stringify(body) });

beforeAll(async () => {
  const admin = new pg.Client({ connectionString: ADMIN_URL }); await admin.connect();
  await admin.query(`CREATE DATABASE ${DB}`); await admin.end();
  await migrate(url);
  owner = new pg.Client({ connectionString: url }); await owner.connect();
  appPool = new pg.Pool({ connectionString: url, max: 4 }); setPool(appPool);
  await owner.query("INSERT INTO permissions VALUES ('church.manage','x'),('members.manage','x')");
  for (const slug of ["eg-a", "eg-b"]) {
    const id = (await owner.query("INSERT INTO churches(slug,name) VALUES ($1,$1) RETURNING id", [slug])).rows[0].id;
    if (slug === "eg-a") A = id; else B = id;
    for (const [code, perms] of [["church_admin", ["church.manage", "members.manage"]], ["pastor", ["members.manage"]], ["member", []]] as const) {
      const rid = (await owner.query("INSERT INTO roles(church_id,code,label) VALUES ($1,$2,$2) RETURNING id", [id, code])).rows[0].id;
      for (const p of perms) await owner.query("INSERT INTO role_permissions VALUES ($1,$2,$3)", [id, rid, p]);
    }
  }
  process.env.CHURCH_SLUG = "eg-a";
});
afterAll(async () => {
  await appPool.end();
  await owner.end();
  const admin = new pg.Client({ connectionString: ADMIN_URL }); await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`); await admin.end();
});

describe("connexion et sessions", () => {
  it("connecte avec le bon mot de passe et valide la session", async () => {
    await mkUser("admin@a.test", A, "church_admin");
    const s = await login(A, "ADMIN@a.test ", PW);
    const info = await validateSession(A, s.token);
    expect(info?.role).toBe("church_admin");
    expect(info?.permissions).toContain("church.manage");
  });
  it("refuse un mauvais mot de passe et un compte inconnu avec le même message", async () => {
    const e1 = await login(A, "admin@a.test", "faux").catch((e) => e);
    const e2 = await login(A, "inconnu@a.test", "faux").catch((e) => e);
    expect(e1).toBeInstanceOf(AuthError); expect(e1.status).toBe(401);
    expect(e2.message).toBe(e1.message);
  });
  it("le jeton n'est jamais stocké en clair", async () => {
    const s = await login(A, "admin@a.test", PW);
    expect((await owner.query("SELECT 1 FROM sessions WHERE token_hash = $1", [s.token])).rowCount).toBe(0);
  });
  it("la déconnexion révoque la session", async () => {
    const s = await login(A, "admin@a.test", PW);
    await logout(A, s.token);
    expect(await validateSession(A, s.token)).toBeNull();
  });
  it("une session expirée est refusée", async () => {
    const s = await login(A, "admin@a.test", PW);
    await owner.query("UPDATE sessions SET expires_at = now() - interval '1 minute'");
    expect(await validateSession(A, s.token)).toBeNull();
  });
  it("verrouille après trop d'échecs, même avec le bon mot de passe", async () => {
    await mkUser("lock@a.test", A, "member");
    for (let i = 0; i < MAX_FAILED_LOGINS; i++) await login(A, "lock@a.test", "faux").catch(() => {});
    const e = await login(A, "lock@a.test", PW).catch((x) => x);
    expect(e.status).toBe(429);
  });
});

describe("isolation entre églises", () => {
  it("un utilisateur d'une église ne peut pas se connecter à une autre", async () => {
    const e = await login(B, "admin@a.test", PW).catch((x) => x);
    expect(e.status).toBe(401);
  });
  it("un jeton de l'église A est invalide dans l'église B", async () => {
    const s = await login(A, "admin@a.test", PW);
    expect(await validateSession(B, s.token)).toBeNull();
  });
});

describe("invitations et permissions", () => {
  it("un membre sans permission ne peut pas inviter", async () => {
    await mkUser("membre@a.test", A, "member");
    const s = await validateSession(A, (await login(A, "membre@a.test", PW)).token);
    await expect(createInvitation(s!, "x@a.test", "member")).rejects.toMatchObject({ status: 403 });
  });
  it("un pasteur ne peut pas créer un administrateur (anti-élévation)", async () => {
    await mkUser("pasteur@a.test", A, "pastor");
    const s = await validateSession(A, (await login(A, "pasteur@a.test", PW)).token);
    await expect(createInvitation(s!, "x@a.test", "church_admin")).rejects.toMatchObject({ status: 403 });
    await expect(createInvitation(s!, "x@a.test", "member")).resolves.toBeTruthy();
  });
  it("flux complet : invitation, acceptation, connexion, jeton à usage unique", async () => {
    const admin = await validateSession(A, (await login(A, "admin@a.test", PW)).token);
    const inv = await createInvitation(admin!, "Nouveau@A.test", "member");
    await expect(acceptInvitation(A, inv.token, "Nouveau", "court")).rejects.toMatchObject({ status: 400 });
    const s = await acceptInvitation(A, inv.token, "Nouveau", PW);
    expect((await validateSession(A, s.token))?.role).toBe("member");
    await expect(acceptInvitation(A, inv.token, "Nouveau", PW)).rejects.toMatchObject({ status: 404 });
  });
  it("une invitation de l'église A est inutilisable dans l'église B", async () => {
    const admin = await validateSession(A, (await login(A, "admin@a.test", PW)).token);
    const inv = await createInvitation(admin!, "autre@a.test", "member");
    await expect(acceptInvitation(B, inv.token, "X", PW)).rejects.toMatchObject({ status: 404 });
  });
  it("l'audit trace les actions sans secret", async () => {
    const r = await owner.query("SELECT action, metadata::text AS m FROM audit_logs WHERE church_id=$1", [A]);
    expect(r.rows.map((x) => x.action)).toEqual(expect.arrayContaining(["auth.login", "invitation.create", "invitation.accept"]));
    expect(r.rows.every((x) => !/password|token/i.test(x.m))).toBe(true);
  });
});

describe("routes HTTP", () => {
  it("login (cookie) puis /me puis refus sans session", async () => {
    const res = await loginRoute(post("/api/auth/login", { email: "admin@a.test", password: PW }));
    expect(res.status).toBe(200);
    const cookie = res.headers.get("set-cookie")!;
    expect(cookie).toMatch(/HttpOnly/); expect(cookie).toMatch(/SameSite=Lax/);
    const me = await meRoute(new Request("http://x/api/auth/me", { headers: { cookie: cookie.split(";")[0]! } }));
    expect((await me.json()).role).toBe("church_admin");
    expect((await meRoute(new Request("http://x/api/auth/me"))).status).toBe(401);
  });
  it("le client mobile reçoit un jeton Bearer utilisable", async () => {
    const res = await loginRoute(post("/api/auth/login", { email: "admin@a.test", password: PW, client: "mobile" }));
    const { token } = await res.json();
    const me = await meRoute(new Request("http://x/api/auth/me", { headers: { authorization: `Bearer ${token}` } }));
    expect(me.status).toBe(200);
  });
  it("refuse une origine étrangère (CSRF) et un corps non JSON", async () => {
    const bad = await loginRoute(post("/api/auth/login", { email: "admin@a.test", password: PW }, { origin: "http://evil.test" }));
    expect(bad.status).toBe(403);
    const txt = await loginRoute(new Request("http://x/api/auth/login", { method: "POST", headers: { host: "x" }, body: "a=b" }));
    expect(txt.status).toBe(400);
  });
  it("POST /invitations exige la permission", async () => {
    const res = await inviteRoute(post("/api/invitations", { email: "z@a.test", role: "member" }));
    expect(res.status).toBe(401);
  });
});
