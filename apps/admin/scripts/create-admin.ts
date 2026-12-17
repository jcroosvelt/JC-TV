// Crée le premier administrateur d'une église. Usage :
//   CHURCH_SLUG=demo ADMIN_EMAIL=... ADMIN_PASSWORD=... DATABASE_URL=... pnpm --filter @jc-tv/admin create-admin
import pg from "pg";
import { hashPassword, MIN_PASSWORD_LENGTH } from "../src/lib/password";

const { CHURCH_SLUG, ADMIN_EMAIL, ADMIN_PASSWORD, ADMIN_NAME = "Administrateur", DATABASE_URL } = process.env;
if (!CHURCH_SLUG || !ADMIN_EMAIL || !ADMIN_PASSWORD || !DATABASE_URL) throw new Error("CHURCH_SLUG, ADMIN_EMAIL, ADMIN_PASSWORD, DATABASE_URL requis");
if (ADMIN_PASSWORD.length < MIN_PASSWORD_LENGTH) throw new Error("Mot de passe trop court");
async function main() {
  const email = ADMIN_EMAIL!, password = ADMIN_PASSWORD!, slug = CHURCH_SLUG!, dbUrl = DATABASE_URL!;
  const c = new pg.Client({ connectionString: dbUrl });
  await c.connect();
  const church = (await c.query("SELECT id FROM churches WHERE slug=$1", [slug])).rows[0];
  if (!church) throw new Error("Église introuvable (lancer le seed ?)");
  const role = (await c.query("SELECT id FROM roles WHERE church_id=$1 AND code='church_admin'", [church.id])).rows[0];
  const u = (await c.query("INSERT INTO users(email,display_name,password_hash) VALUES ($1,$2,$3) ON CONFLICT (email) DO UPDATE SET password_hash=EXCLUDED.password_hash RETURNING id",
    [email.toLowerCase(), ADMIN_NAME, await hashPassword(password)])).rows[0];
  await c.query("INSERT INTO memberships(church_id,user_id,role_id) VALUES ($1,$2,$3) ON CONFLICT (church_id,user_id) DO UPDATE SET role_id=EXCLUDED.role_id, status='active'", [church.id, u.id, role.id]);
  console.log("Administrateur prêt :", email);
  await c.end();
}
main().catch((e) => { console.error(e.message); process.exit(1); });
