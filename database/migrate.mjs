// Exécuteur de migrations versionnées : applique chaque fichier une seule fois, dans l'ordre.
import { readdirSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import pg from "pg";

const dir = join(dirname(fileURLToPath(import.meta.url)), "migrations");

export async function migrate(connectionString = process.env.DATABASE_URL) {
  if (!connectionString) throw new Error("DATABASE_URL manquant");
  const c = new pg.Client({ connectionString });
  await c.connect();
  try {
    await c.query(`CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`);
    const done = new Map((await c.query("SELECT name, checksum FROM schema_migrations")).rows.map((r) => [r.name, r.checksum]));
    for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
      const sql = readFileSync(join(dir, f), "utf8");
      const sum = createHash("sha256").update(sql).digest("hex");
      if (done.has(f)) {
        if (done.get(f) !== sum) throw new Error(`Migration ${f} modifiée après application`);
        continue;
      }
      await c.query("BEGIN");
      try { await c.query(sql); await c.query("INSERT INTO schema_migrations(name, checksum) VALUES ($1,$2)", [f, sum]); await c.query("COMMIT"); }
      catch (e) { await c.query("ROLLBACK"); throw new Error(`Migration ${f} échouée : ${e.message}`); }
      console.log("appliquée :", f);
    }
  } finally { await c.end(); }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await migrate();
