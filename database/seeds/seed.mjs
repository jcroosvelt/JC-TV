// Données FICTIVES de démonstration (aucune donnée réelle). Usage : DATABASE_URL=... pnpm --filter @jc-tv/database seed
import pg from "pg";
const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
await c.connect();
const perms = [
  ["church.manage", "Gérer les paramètres de l'église"], ["members.manage", "Gérer les membres"],
  ["content.write", "Créer et modifier les contenus"], ["media.write", "Gérer directs, radio et médias"],
  ["finance.read", "Consulter dons et rapports"], ["moderation.write", "Modérer chats et signalements"],
  ["shop.write", "Gérer le catalogue, le stock et les commandes"], ["payments.verify", "Vérifier les paiements et dons, rapprochement"],
];
for (const [code, d] of perms) await c.query("INSERT INTO permissions VALUES ($1,$2) ON CONFLICT DO NOTHING", [code, d]);
const church = (await c.query(`INSERT INTO churches(slug,name,short_name) VALUES ('demo','Église de démonstration','Démo')
  ON CONFLICT (slug) DO UPDATE SET name=EXCLUDED.name RETURNING id`)).rows[0].id;
await c.query("INSERT INTO church_settings(church_id,languages,enabled_modules) VALUES ($1,ARRAY['fr','ht'],ARRAY['home','live','prayer','events']) ON CONFLICT DO NOTHING", [church]);
const roles = { church_admin: ["Administrateur", perms.map((p) => p[0])], pastor: ["Prêtre / curé", ["content.write", "members.manage"]],
  treasurer: ["Trésorier", ["finance.read", "payments.verify", "shop.write"]], media: ["Responsable média", ["media.write", "content.write"]],
  moderator: ["Modérateur", ["moderation.write"]], member: ["Membre", []] };
for (const [code, [label, ps]] of Object.entries(roles)) {
  const id = (await c.query("INSERT INTO roles(church_id,code,label) VALUES ($1,$2,$3) ON CONFLICT (church_id,code) DO UPDATE SET label=EXCLUDED.label RETURNING id", [church, code, label])).rows[0].id;
  for (const p of ps) await c.query("INSERT INTO role_permissions VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [church, id, p]);
}
console.log("Seed OK : église 'demo' avec", Object.keys(roles).length, "rôles.");
await c.end();
