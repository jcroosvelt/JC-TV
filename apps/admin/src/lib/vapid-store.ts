import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import * as webpush from "web-push";
import { withChurch, type Tx } from "./db";
import { vapidFromEnv, vapidSubject, type VapidConfig } from "./web-push";

/**
 * Clés VAPID d'une église. Celles des variables d'environnement passent d'abord ; sinon le serveur en crée une paire au premier besoin
 * et la garde dans la base, la clé privée chiffrée (AES-256-GCM) avec une clé dérivée de CRON_SECRET : la base seule ne suffit pas.
 * Si CRON_SECRET change, la paire devient illisible : une nouvelle est créée et les navigateurs se réabonnent à l'ouverture de l'application.
 */
const key = (secret: string, churchId: string) => Buffer.from(hkdfSync("sha256", secret, churchId, "jc-tv vapid v1", 32));

function seal(privateKey: string, k: Buffer): string {
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", k, iv);
  const data = Buffer.concat([c.update(privateKey, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), data]).toString("base64url");
}

function open(sealed: string, k: Buffer): string | null {
  try {
    const b = Buffer.from(sealed, "base64url"), d = createDecipheriv("aes-256-gcm", k, b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
  } catch { return null; }
}

const read = async (tx: Tx) => (await tx.query("SELECT public_key, private_key_enc FROM push_keys")).rows[0] as { public_key: string; private_key_enc: string } | undefined;

export async function vapidFor(churchId: string, env: Record<string, string | undefined> = process.env): Promise<VapidConfig | null> {
  const fromEnv = vapidFromEnv(env);
  if (fromEnv) return fromEnv;
  const secret = env.CRON_SECRET, subject = vapidSubject(env);
  if (!secret || secret.length < 16 || !subject) return null;
  const k = key(secret, churchId);
  return withChurch(churchId, async (tx) => {
    let row = await read(tx);
    let privateKey = row ? open(row.private_key_enc, k) : null;
    if (!privateKey) {
      const fresh = webpush.generateVAPIDKeys();
      // Deux requêtes simultanées : une seule paire est gardée, l'autre relit celle-ci.
      await tx.query(
        `INSERT INTO push_keys(church_id,public_key,private_key_enc) VALUES ($1,$2,$3)
         ON CONFLICT (church_id) DO UPDATE SET public_key = EXCLUDED.public_key, private_key_enc = EXCLUDED.private_key_enc, created_at = now()
          WHERE push_keys.private_key_enc = $4`, [churchId, fresh.publicKey, seal(fresh.privateKey, k), row?.private_key_enc ?? ""]);
      row = (await read(tx))!;
      privateKey = open(row.private_key_enc, k);
    }
    return privateKey ? { publicKey: row!.public_key, privateKey, subject } : null;
  });
}
