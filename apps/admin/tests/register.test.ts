import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { migrate } from "../../../database/migrate.mjs";
import { setPool } from "@/lib/db";
import { hashPassword } from "@/lib/password";
import { login, validateSession } from "@/lib/auth";
import { registerMember } from "@/lib/register";
import { publicConfig, updateSettings } from "@/lib/settings";

const ADMIN_URL = process.env.TEST_ADMIN_URL ?? "postgres://postgres@localhost:5433/postgres";
const DB = `jctv_reg_${process.pid}`;
const url = ADMIN_URL.replace(/\/[^/]*$/, `/${DB}`);
const PW = "motdepasse-solide-1";
let owner: pg.Client, appPool: pg.Pool, A: string, B: string;

beforeAll(async () => {
  const a = new pg.Client({ connectionString: ADMIN_URL }); await a.connect();
  await a.query(`CREATE DATABASE ${DB}`); await a.end();
  await migrate(url);
  owner = new pg.Client({ connectionString: url }); await owner.connect();
  appPool = new pg.Pool({ connectionString: url, max: 4 }); setPool(appPool);
  await owner.query("INSERT INTO permissions VALUES ('church.manage','x'),('members.manage','x')");
  for (const slug of ["eg-a", "eg-b"]) {
    const id = (await owner.query("INSERT INTO churches(slug,name) VALUES ($1,$2) RETURNING id", [slug, "Église " + slug])).rows[0].id;
    slug === "eg-a" ? (A = id) : (B = id);
    await owner.query("INSERT INTO church_settings(church_id) VALUES ($1)", [id]);
    for (const [code, perms] of [["church_admin", ["church.manage", "members.manage"]], ["member", []]] as [string, string[]][]) {
      const rid = (await owner.query("INSERT INTO roles(church_id,code,label) VALUES ($1,$2,$2) RETURNING id", [id, code])).rows[0].id;
      for (const p of perms) await owner.query("INSERT INTO role_permissions VALUES ($1,$2,$3)", [id, rid, p]);
    }
  }
});
afterAll(async () => {
  await appPool?.end(); await owner?.end();
  const a = new pg.Client({ connectionString: ADMIN_URL }); await a.connect(); await a.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`); await a.end();
});

describe("inscription libre des fidèles", () => {
  it("crée un compte membre (sans privilège), consentement enregistré, session valide", async () => {
    const s = await registerMember(A, "Marie@Test.fr", "Marie", PW, true, "mobile");
    const me = await validateSession(A, s.token);
    expect(me).toMatchObject({ email: "marie@test.fr", role: "member", permissions: [] });
    expect((await owner.query("SELECT count(*)::int n FROM consent_records WHERE purpose='terms_acceptance' AND granted")).rows[0].n).toBe(1);
    expect((await login(A, "marie@test.fr", PW)).token).toBeTruthy();
    expect((await validateSession(B, s.token))).toBeNull();                 // la session ne vaut pas pour une autre église
  });
  it("exige l'acceptation des conditions, un mot de passe solide et un nom", async () => {
    await expect(registerMember(A, "x@test.fr", "X", PW, false)).rejects.toMatchObject({ status: 400 });
    await expect(registerMember(A, "x@test.fr", "X", "court", true)).rejects.toMatchObject({ status: 400 });
    await expect(registerMember(A, "x@test.fr", "   ", PW, true)).rejects.toMatchObject({ status: 400 });
  });
  it("ne révèle ni n'écrase un compte existant : même refus, mot de passe inchangé", async () => {
    await expect(registerMember(A, "marie@test.fr", "Pirate", "autre-mot-de-passe-1", true)).rejects.toMatchObject({ status: 409, message: /Impossible de créer/ });
    await expect(registerMember(A, "marie@test.fr", "Marie", PW, true)).rejects.toMatchObject({ status: 409 });   // déjà membre
    expect((await login(A, "marie@test.fr", PW)).token).toBeTruthy();
    await expect(login(A, "marie@test.fr", "autre-mot-de-passe-1")).rejects.toMatchObject({ status: 401 });
  });
  it("un compte d'une autre église peut rejoindre celle-ci avec SON mot de passe uniquement", async () => {
    const u = (await owner.query("INSERT INTO users(email,display_name,password_hash) VALUES ('paul@test.fr','Paul',$1) RETURNING id", [await hashPassword(PW)])).rows[0].id;
    const rid = (await owner.query("SELECT id FROM roles WHERE church_id=$1 AND code='member'", [B])).rows[0].id;
    await owner.query("INSERT INTO memberships(church_id,user_id,role_id) VALUES ($1,$2,$3)", [B, u, rid]);
    await expect(registerMember(A, "paul@test.fr", "Paul", "mauvais-mot-de-passe", true)).rejects.toMatchObject({ status: 409 });
    expect((await registerMember(A, "paul@test.fr", "Paul", PW, true)).token).toBeTruthy();
  });
  it("l'administrateur peut fermer les inscriptions ; la config publique l'indique", async () => {
    expect((await publicConfig(A)).registrationOpen).toBe(true);
    await owner.query("INSERT INTO users(email,display_name,password_hash) VALUES ('adm@test.fr','Adm',$1)", [await hashPassword(PW)]);
    const rid = (await owner.query("SELECT id FROM roles WHERE church_id=$1 AND code='church_admin'", [A])).rows[0].id;
    await owner.query("INSERT INTO memberships(church_id,user_id,role_id) SELECT $1,id,$2 FROM users WHERE email='adm@test.fr'", [A, rid]);
    const adm = (await validateSession(A, (await login(A, "adm@test.fr", PW)).token))!;
    await updateSettings(adm, { registrationOpen: false });
    expect((await publicConfig(A)).registrationOpen).toBe(false);
    await expect(registerMember(A, "nouveau@test.fr", "N", PW, true)).rejects.toMatchObject({ status: 403 });
    expect((await publicConfig(B)).registrationOpen).toBe(true);           // l'autre église n'est pas touchée
    await updateSettings(adm, { registrationOpen: true });
  });
  it("frein global : au plus 30 inscriptions par heure", async () => {
    // déjà 2 inscriptions réussies dans ce fichier (Marie, Paul) : 28 de plus atteignent 30
    for (let i = 0; i < 28; i++) await registerMember(A, `f${i}@test.fr`, "F", PW, true);
    await expect(registerMember(A, "trop@test.fr", "G", PW, true)).rejects.toMatchObject({ status: 429 });
  }, 60000);
});
