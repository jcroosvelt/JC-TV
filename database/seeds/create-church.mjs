// Crée une VRAIE église (aucune donnée fictive) avec le catalogue de permissions et les 6 rôles standards.
// Usage : DATABASE_URL=... CHURCH_SLUG=mon-eglise CHURCH_NAME="Nom officiel" [CHURCH_SHORT_NAME=...] [CHURCH_TIMEZONE=America/Port-au-Prince]
//         [CHURCH_LANGUAGES=fr,ht] [CHURCH_MODULES=home,reading,prayer,live,bible] pnpm --filter @jc-tv/database create-church
// Idempotent. Le premier administrateur se crée ensuite avec apps/admin : pnpm --filter @jc-tv/admin create-admin
import pg from "pg";
const { DATABASE_URL, CHURCH_SLUG, CHURCH_NAME, CHURCH_SHORT_NAME, CHURCH_TIMEZONE = "America/Port-au-Prince", CHURCH_LANGUAGES = "fr", CHURCH_MODULES = "home,reading,prayer,bible" } = process.env;
if (!DATABASE_URL || !CHURCH_SLUG || !CHURCH_NAME) throw new Error("DATABASE_URL, CHURCH_SLUG et CHURCH_NAME sont requis");
if (!/^[a-z0-9-]{2,40}$/.test(CHURCH_SLUG)) throw new Error("CHURCH_SLUG : 2 à 40 caractères a-z, 0-9, tiret");
const list = (s) => s.split(",").map((x) => x.trim()).filter(Boolean);
const perms = [
  ["church.manage", "Gérer les paramètres de l'église"], ["members.manage", "Gérer les membres"],
  ["content.write", "Créer et modifier les contenus"], ["media.write", "Gérer directs, radio et médias"],
  ["finance.read", "Consulter dons et rapports"], ["moderation.write", "Modérer chats et signalements"],
  ["shop.write", "Gérer le catalogue, le stock et les commandes"], ["payments.verify", "Vérifier les paiements et dons, rapprochement"],
];
// requests.read (demandes confidentielles) est volontairement absent du rôle administrateur : à attribuer explicitement au prêtre / curé.
const roles = { church_admin: ["Administrateur", perms.map((p) => p[0]).filter((c) => c !== "requests.read")], pastor: ["Prêtre / curé", ["content.write", "members.manage", "requests.read"]],
  treasurer: ["Trésorier", ["finance.read", "payments.verify", "shop.write"]], media: ["Responsable média", ["media.write", "content.write"]],
  moderator: ["Modérateur", ["moderation.write"]], member: ["Membre", []] };
const c = new pg.Client({ connectionString: DATABASE_URL });
await c.connect();
try {
  await c.query("BEGIN");
  for (const [code, d] of perms) await c.query("INSERT INTO permissions VALUES ($1,$2) ON CONFLICT DO NOTHING", [code, d]);
  const church = (await c.query(`INSERT INTO churches(slug,name,short_name,timezone) VALUES ($1,$2,$3,$4)
    ON CONFLICT (slug) DO UPDATE SET name=EXCLUDED.name, short_name=EXCLUDED.short_name, timezone=EXCLUDED.timezone RETURNING id`,
    [CHURCH_SLUG, CHURCH_NAME, CHURCH_SHORT_NAME || null, CHURCH_TIMEZONE])).rows[0].id;
  await c.query("INSERT INTO church_settings(church_id,languages,enabled_modules) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [church, list(CHURCH_LANGUAGES), list(CHURCH_MODULES)]);
  for (const [code, [label, ps]] of Object.entries(roles)) {
    const id = (await c.query("INSERT INTO roles(church_id,code,label) VALUES ($1,$2,$3) ON CONFLICT (church_id,code) DO UPDATE SET label=EXCLUDED.label RETURNING id", [church, code, label])).rows[0].id;
    for (const p of ps) await c.query("INSERT INTO role_permissions VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [church, id, p]);
  }
  await c.query("COMMIT");
  console.log(`Église « ${CHURCH_NAME} » (${CHURCH_SLUG}) prête avec ${Object.keys(roles).length} rôles.`);
} catch (e) { await c.query("ROLLBACK"); throw e; } finally { await c.end(); }
