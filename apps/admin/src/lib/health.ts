import { cleanDatabaseUrl, getPool, resolveChurchId } from "./db";

/**
 * Diagnostic de déploiement, sans aucun secret : présence des variables (oui/non), puis chaque étape de la base
 * avec, en cas d'échec, uniquement le CODE d'erreur PostgreSQL ou réseau (jamais le message, qui peut contenir une adresse).
 */
export async function healthReport() {
  const r = {
    env: {
      DATABASE_URL: !!process.env.DATABASE_URL,
      DATABASE_URL_has_password: false,
      DATABASE_URL_was_dirty: false,
      DATABASE_URL_host_ok: false,
      DATABASE_URL_database: "",
      DATABASE_URL_host_length: 0,
      DATABASE_URL_host_tail: "",
      DATABASE_URL_host_bad_chars: [] as string[],
      DATABASE_URL_scheme: "",
      CHURCH_SLUG: !!process.env.CHURCH_SLUG,
      CRON_SECRET: (process.env.CRON_SECRET ?? "").length >= 16,
    },
    db: { connect: "non testé" as string, role_app_user: "non testé" as string, church: "non testé" as string, migrations: null as number | null },
  };
  try {
    const raw = process.env.DATABASE_URL ?? "";
    const clean = cleanDatabaseUrl(raw);
    r.env.DATABASE_URL_was_dirty = clean !== raw;
    const u = new URL(clean);
    r.env.DATABASE_URL_has_password = !!u.password;
    r.env.DATABASE_URL_host_ok = /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname);
    r.env.DATABASE_URL_scheme = u.protocol;
    r.env.DATABASE_URL_host_length = u.hostname.length;
    r.env.DATABASE_URL_host_tail = u.hostname.split(".").slice(1).join(".").slice(0, 60);
    r.env.DATABASE_URL_host_bad_chars = [...new Set([...u.hostname].filter((c) => !/[a-z0-9.-]/i.test(c)).map((c) => "U+" + c.codePointAt(0)!.toString(16)))].slice(0, 10);
    r.env.DATABASE_URL_database = u.pathname.replace(/^\//, "").slice(0, 30);
  } catch { /* adresse invalide : les booléens restent false */ }
  const code = (e: unknown) => String((e as { code?: string })?.code ?? (e instanceof Error ? e.name : "inconnu")).slice(0, 40);
  if (!r.env.DATABASE_URL) return r;
  try {
    const pool = getPool();
    await pool.query("SELECT 1");
    r.db.connect = "ok";
    r.db.migrations = (await pool.query("SELECT count(*)::int AS n FROM schema_migrations")).rows[0].n;
    try { await pool.query("BEGIN"); await pool.query("SET LOCAL ROLE app_user"); r.db.role_app_user = "ok"; } catch (e) { r.db.role_app_user = `échec ${code(e)}`; } finally { await pool.query("ROLLBACK").catch(() => undefined); }
  } catch (e) { r.db.connect = `échec ${code(e)}`; return r; }
  try {
    const slug = process.env.CHURCH_SLUG;
    r.db.church = !slug ? "CHURCH_SLUG manquant" : (await resolveChurchId(slug)) ? "ok" : "introuvable";
  } catch (e) { r.db.church = `échec ${code(e)}`; }
  return r;
}
