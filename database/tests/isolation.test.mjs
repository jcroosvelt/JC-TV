// Tests d'isolation entre deux églises (exécutés contre un PostgreSQL de test).
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { migrate } from "../migrate.mjs";

const ADMIN_URL = process.env.TEST_ADMIN_URL ?? "postgres://postgres@localhost:5433/postgres";
const DB = `jctv_test_${process.pid}`;
let admin, c, A, B;
const dbUrl = (u) => u.replace(/\/[^/]*$/, `/${DB}`);

// Exécute fn comme l'application : rôle app_user soumis au RLS, contexte d'église posé par le serveur.
async function asApp(churchId, fn) {
  await c.query("BEGIN");
  try {
    await c.query("SET LOCAL ROLE app_user");
    if (churchId) await c.query("SELECT set_config('app.church_id', $1, true)", [churchId]);
    return await fn();
  } finally { await c.query("ROLLBACK"); }
}

before(async () => {
  admin = new pg.Client({ connectionString: ADMIN_URL }); await admin.connect();
  await admin.query(`CREATE DATABASE ${DB}`);
  await migrate(dbUrl(ADMIN_URL));
  c = new pg.Client({ connectionString: dbUrl(ADMIN_URL) }); await c.connect();
  // Données fictives (propriétaire, hors RLS).
  A = (await c.query("INSERT INTO churches(slug,name) VALUES ('eglise-a','Église A') RETURNING id")).rows[0].id;
  B = (await c.query("INSERT INTO churches(slug,name) VALUES ('eglise-b','Église B') RETURNING id")).rows[0].id;
  await c.query("INSERT INTO church_settings(church_id) VALUES ($1),($2)", [A, B]);
  await c.query("INSERT INTO roles(church_id,code,label) VALUES ($1,'member','Membre'),($2,'member','Membre')", [A, B]);
  await c.query("INSERT INTO audit_logs(church_id,action) VALUES ($1,'a.test'),($2,'b.test')", [A, B]);
});
after(async () => { await c?.end(); await admin.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`); await admin.end(); });

test("sans contexte d'église, l'application ne voit rien", async () => {
  await asApp(null, async () => {
    for (const t of ["churches", "church_settings", "roles", "audit_logs"])
      assert.equal((await c.query(`SELECT 1 FROM ${t}`)).rowCount, 0, t);
  });
});

test("l'église A ne voit que ses données", async () => {
  await asApp(A, async () => {
    assert.deepEqual((await c.query("SELECT slug FROM churches")).rows.map((r) => r.slug), ["eglise-a"]);
    assert.equal((await c.query("SELECT 1 FROM roles")).rowCount, 1);
    assert.deepEqual((await c.query("SELECT action FROM audit_logs")).rows.map((r) => r.action), ["a.test"]);
  });
});

test("l'église A ne peut pas lire une ligne de B par son identifiant", async () => {
  await asApp(A, async () => {
    assert.equal((await c.query("SELECT 1 FROM churches WHERE id=$1", [B])).rowCount, 0);
    assert.equal((await c.query("SELECT 1 FROM roles WHERE church_id=$1", [B])).rowCount, 0);
  });
});

test("l'église A ne peut pas écrire dans B", async () => {
  await asApp(A, async () => {
    await assert.rejects(c.query("INSERT INTO audit_logs(church_id,action) VALUES ($1,'intrusion')", [B]), /row-level security/);
  });
  await asApp(A, async () => {
    assert.equal((await c.query("UPDATE church_settings SET languages=ARRAY['en'] WHERE church_id=$1", [B])).rowCount, 0);
    assert.equal((await c.query("DELETE FROM roles WHERE church_id=$1", [B])).rowCount, 0);
  });
});

test("un rôle d'une autre église ne peut pas être attribué", async () => {
  const u = (await c.query("INSERT INTO users(email,display_name) VALUES ('x@example.test','X') RETURNING id")).rows[0].id;
  const roleB = (await c.query("SELECT id FROM roles WHERE church_id=$1", [B])).rows[0].id;
  await assert.rejects(c.query("INSERT INTO memberships(church_id,user_id,role_id) VALUES ($1,$2,$3)", [A, u, roleB]), /foreign key/);
});

test("le journal d'audit est immuable pour l'application", async () => {
  await asApp(A, async () => {
    await assert.rejects(c.query("DELETE FROM audit_logs"), /permission denied/);
  });
  await asApp(A, async () => {
    await assert.rejects(c.query("UPDATE audit_logs SET action='x'"), /permission denied/);
  });
});

test("l'application ne peut pas contourner le RLS", async () => {
  const r = await c.query("SELECT rolbypassrls FROM pg_roles WHERE rolname='app_user'");
  assert.equal(r.rows[0].rolbypassrls, false);
});
