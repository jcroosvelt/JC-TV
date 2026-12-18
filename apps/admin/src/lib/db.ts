import pg from "pg";

let pool: pg.Pool | undefined;

/**
 * Nettoie une adresse de base collée depuis une console : espaces, retours à la ligne, guillemets, commande « psql '…' » autour,
 * et le paramètre channel_binding (inutile : la connexion est déjà chiffrée en TLS, et il fait échouer certains environnements).
 */
export function cleanDatabaseUrl(raw: string): string {
  let s = raw.trim().replace(/^psql\s+/i, "").trim().replace(/^["']+|["']+$/g, "").trim().replace(/\s+/g, "");
  const m = /^(postgres(?:ql)?:\/\/[^?]*)(?:\?(.*))?$/.exec(s);
  if (!m) return s;
  const q = (m[2] ?? "").split("&").filter((x) => x && !/^channel_binding=/i.test(x));
  return q.length ? `${m[1]}?${q.join("&")}` : m[1]!;
}

export function getPool(url = process.env.DATABASE_URL): pg.Pool {
  if (pool) return pool;
  if (!url) throw new Error("DATABASE_URL manquant");
  return (pool = new pg.Pool({ connectionString: cleanDatabaseUrl(url), max: 5 }));
}
export function setPool(p: pg.Pool) { pool = p; }

export type Tx = pg.PoolClient;

/** Transaction exécutée avec le rôle applicatif (soumis au RLS) et le contexte d'église posé par le serveur. */
export async function withChurch<T>(churchId: string | null, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const tx = await getPool().connect();
  try {
    await tx.query("BEGIN");
    await tx.query("SET LOCAL ROLE app_user");
    if (churchId) await tx.query("SELECT set_config('app.church_id', $1, true)", [churchId]);
    const out = await fn(tx);
    await tx.query("COMMIT");
    return out;
  } catch (e) {
    await tx.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    tx.release();
  }
}

export async function resolveChurchId(slug: string): Promise<string | null> {
  return withChurch(null, async (tx) =>
    (await tx.query("SELECT church_id_by_slug($1) AS id", [slug])).rows[0]?.id ?? null);
}
