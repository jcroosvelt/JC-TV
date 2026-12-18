import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { migrate } from "../../../database/migrate.mjs";

/**
 * Audit automatique de l'isolation entre églises, sur TOUT le schéma (y compris les tables ajoutées plus tard) :
 * une nouvelle table avec church_id sans RLS forcée, sans politique ou sans index fait échouer ce test.
 */
const ADMIN_URL = process.env.TEST_ADMIN_URL ?? "postgres://postgres@localhost:5433/postgres";
const DB = `jctv_audit_${process.pid}`;
const url = ADMIN_URL.replace(/\/[^/]*$/, `/${DB}`);
let owner: pg.Client;
let tenantTables: string[] = [];

beforeAll(async () => {
  const a = new pg.Client({ connectionString: ADMIN_URL }); await a.connect(); await a.query(`CREATE DATABASE ${DB}`); await a.end();
  await migrate(url);
  owner = new pg.Client({ connectionString: url }); await owner.connect();
  tenantTables = (await owner.query(
    `SELECT c.table_name FROM information_schema.columns c JOIN information_schema.tables t USING (table_schema, table_name)
      WHERE c.table_schema='public' AND c.column_name='church_id' AND t.table_type='BASE TABLE' ORDER BY 1`)).rows.map((r) => r.table_name);
});
afterAll(async () => {
  await owner.end();
  const a = new pg.Client({ connectionString: ADMIN_URL }); await a.connect(); await a.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`); await a.end();
});

describe("audit du schéma", () => {
  it("il y a bien des tables par église à auditer", () => { expect(tenantTables.length).toBeGreaterThan(20); });

  it("chaque table par église : RLS activée ET forcée, avec au moins une politique", async () => {
    const rows = (await owner.query(
      `SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity, (SELECT count(*) FROM pg_policy p WHERE p.polrelid=c.oid)::int AS policies
         FROM pg_class c WHERE c.relname = ANY($1) AND c.relkind='r' AND c.relnamespace='public'::regnamespace`, [tenantTables])).rows;
    const bad = rows.filter((r) => !r.relrowsecurity || !r.relforcerowsecurity || r.policies < 1).map((r) => r.relname);
    expect(bad).toEqual([]);
    expect(rows.length).toBe(tenantTables.length);
  });

  it("chaque table par église : colonne church_id NOT NULL", async () => {
    const bad = (await owner.query(
      `SELECT table_name FROM information_schema.columns WHERE table_schema='public' AND column_name='church_id' AND is_nullable='YES' AND table_name = ANY($1)`, [tenantTables])).rows.map((r) => r.table_name);
    // audit_logs : church_id peut devenir NULL si l'église est supprimée (le journal survit) ; ces lignes sont invisibles pour l'application (RLS).
    expect(bad.filter((x) => x !== "audit_logs")).toEqual([]);
  });

  it("chaque politique filtre sur church_id (aucune politique « true » ouverte)", async () => {
    const rows = (await owner.query(
      `SELECT tablename, policyname, qual, with_check FROM pg_policies WHERE schemaname='public' AND tablename = ANY($1)`, [tenantTables])).rows;
    const bad = rows.filter((r) => !/church_id/.test(String(r.qual ?? "")) || (r.with_check && !/church_id/.test(String(r.with_check)))).map((r) => `${r.tablename}.${r.policyname}`);
    expect(bad).toEqual([]);
  });

  it("la table churches est isolée par son identifiant (RLS forcée, politique sur id)", async () => {
    const r = (await owner.query(`SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE relname='churches'`)).rows[0];
    expect(r).toMatchObject({ relrowsecurity: true, relforcerowsecurity: true });
    const p = (await owner.query(`SELECT qual FROM pg_policies WHERE tablename='churches'`)).rows;
    expect(p.length).toBeGreaterThan(0);
    expect(p.every((x) => /\bid\b/.test(String(x.qual)))).toBe(true);
  });

  it("le rôle applicatif ne contourne pas la sécurité par ligne et ne possède aucune table", async () => {
    const role = (await owner.query("SELECT rolbypassrls, rolsuper, rolcanlogin FROM pg_roles WHERE rolname='app_user'")).rows[0];
    expect(role).toMatchObject({ rolbypassrls: false, rolsuper: false });
    const owned = (await owner.query("SELECT count(*)::int n FROM pg_tables WHERE schemaname='public' AND tableowner='app_user'")).rows[0].n;
    expect(owned).toBe(0);
  });

  it("le rôle applicatif n'a aucun droit sur les tables sans church_id sauf celles prévues", async () => {
    const globalTables = (await owner.query(
      `SELECT table_name FROM information_schema.tables t WHERE table_schema='public' AND table_type='BASE TABLE' AND table_name <> ALL($1)`, [tenantTables])).rows.map((r) => r.table_name);
    const writable = [] as string[];
    for (const tname of globalTables) {
      const g = (await owner.query(`SELECT has_table_privilege('app_user', $1, 'INSERT') OR has_table_privilege('app_user', $1, 'UPDATE') OR has_table_privilege('app_user', $1, 'DELETE') AS w`, [`public.${tname}`])).rows[0].w;
      if (g) writable.push(tname);
    }
    // Seules tables globales modifiables par l'application : jamais de table « catalogue » (permissions, migrations).
    expect(writable.filter((x) => ["permissions", "schema_migrations"].includes(x))).toEqual([]);
  });

  it("chaque table par église a un index dont la première colonne est church_id (performance des requêtes isolées)", async () => {
    const rows = (await owner.query(
      `SELECT t.relname,
              bool_or((SELECT a.attname FROM pg_attribute a WHERE a.attrelid=i.indrelid AND a.attnum=i.indkey[0]) = 'church_id') AS ok
         FROM pg_class t JOIN pg_index i ON i.indrelid=t.oid WHERE t.relname = ANY($1) AND t.relnamespace='public'::regnamespace GROUP BY t.relname`, [tenantTables])).rows;
    const have = new Set(rows.filter((r) => r.ok).map((r) => r.relname));
    expect(tenantTables.filter((x) => !have.has(x))).toEqual([]);
  });

  it("lecture croisée : avec le contexte de l'église A, aucune ligne de l'église B n'est visible dans AUCUNE table", async () => {
    const A = (await owner.query("INSERT INTO churches(slug,name) VALUES ('aud-a','A') RETURNING id")).rows[0].id;
    const B = (await owner.query("INSERT INTO churches(slug,name) VALUES ('aud-b','B') RETURNING id")).rows[0].id;
    await owner.query("INSERT INTO roles(church_id,code,label) VALUES ($1,'r','R'),($2,'r','R')", [A, B]);
    const c = await owner.query("BEGIN");
    void c;
    try {
      await owner.query("SET LOCAL ROLE app_user");
      await owner.query("SELECT set_config('app.church_id', $1, true)", [A]);
      const leaks: string[] = [];
      for (const tname of tenantTables) {
        await owner.query("SAVEPOINT s");
        try {
          const r = await owner.query(`SELECT count(*)::int n FROM "${tname}" WHERE church_id = $1`, [B]);
          if (r.rows[0].n > 0) leaks.push(tname);
        } catch { /* table sans droit de lecture : aucune fuite possible */ }
        await owner.query("ROLLBACK TO s");
      }
      expect(leaks).toEqual([]);
      const own = (await owner.query(`SELECT count(*)::int n FROM roles`)).rows[0].n;
      expect(own).toBe(1);   // la ligne de B est invisible, celle de A seule est vue
    } finally { await owner.query("ROLLBACK"); }
  });
});
