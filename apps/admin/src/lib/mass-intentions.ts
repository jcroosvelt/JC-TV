import { z } from "zod";
import { withChurch, type Tx } from "./db";
import { AuthError, requirePermission, type SessionInfo } from "./auth";
import { rateLimit } from "./rate-limit";

const bad = (m = "Requête invalide.") => new AuthError(400, m);
const uuidOk = (id: string) => { if (!z.string().uuid().safeParse(id).success) throw new AuthError(404, "Introuvable."); };
const audit = (tx: Tx, a: SessionInfo, action: string, entity: string, id: string | null) =>
  tx.query("INSERT INTO audit_logs(church_id,actor_user_id,action,entity,entity_id) VALUES ($1,$2,$3,$4,$5)", [a.churchId, a.userId, action, entity, id]);

/** Options proposées au départ à chaque église (modifiables ensuite). */
export const DEFAULT_TYPES = ["Action de grâce", "Requiem (pour un défunt)", "Guérison et santé", "Protection de la famille", "Pardon et réconciliation", "Pour les vivants (intention particulière)", "Pour les âmes du purgatoire", "Messe votive", "Messe grégorienne (30 jours)", "Neuvaine", "Pour la paix", "Pour les vocations"];
export const DEFAULT_CIRCUMSTANCES = ["Anniversaire de naissance", "Anniversaire de mariage", "Anniversaire de décès", "Anniversaire d'ordination ou de vie religieuse", "Naissance d'un enfant", "Baptême", "Première communion ou confirmation", "Fiançailles ou mariage", "Réussite (examens, diplôme, emploi)", "Voyage", "Maladie ou opération", "Deuil", "Levée de deuil", "Nouvelle année", "Faveur reçue", "Autre"];

async function ensureDefaults(tx: Tx, churchId: string) {
  const s = (await tx.query("SELECT mass_defaults_seeded AS s FROM church_settings WHERE church_id = $1 FOR UPDATE", [churchId])).rows[0];
  if (!s || s.s) return;
  let i = 0;
  for (const l of DEFAULT_TYPES) await tx.query("INSERT INTO mass_intention_options(church_id,kind,label,sort_order) VALUES ($1,'type',$2,$3) ON CONFLICT DO NOTHING", [churchId, l, i++]);
  i = 0;
  for (const l of DEFAULT_CIRCUMSTANCES) await tx.query("INSERT INTO mass_intention_options(church_id,kind,label,sort_order) VALUES ($1,'circumstance',$2,$3) ON CONFLICT DO NOTHING", [churchId, l, i++]);
  await tx.query("UPDATE church_settings SET mass_defaults_seeded = true WHERE church_id = $1", [churchId]);
}

const optCols = `id, kind, label, sort_order AS "sortOrder", active`;
/** Options de formulaire. `all` (personnel) inclut les options masquées. */
export async function listMassOptions(a: SessionInfo, all = false) {
  if (all) requirePermission(a, "requests.read");
  return withChurch(a.churchId, async (tx) => {
    await ensureDefaults(tx, a.churchId);
    const rows = (await tx.query(`SELECT ${optCols} FROM mass_intention_options ${all ? "" : "WHERE active"} ORDER BY sort_order, label`)).rows;
    return { types: rows.filter((r) => r.kind === "type"), circumstances: rows.filter((r) => r.kind === "circumstance") };
  });
}

const OptionInput = z.object({ kind: z.enum(["type", "circumstance"]), label: z.string().trim().min(1, "Libellé requis.").max(100) }).strict();
const OptionPatch = z.object({ label: z.string().trim().min(1).max(100), active: z.boolean(), sortOrder: z.number().int().min(0).max(100000) }).partial().strict();

export async function addMassOption(a: SessionInfo, raw: unknown) {
  requirePermission(a, "requests.read");
  const p = OptionInput.safeParse(raw);
  if (!p.success) throw bad(p.error.issues[0]?.message);
  return withChurch(a.churchId, async (tx) => {
    await ensureDefaults(tx, a.churchId);
    const dup = (await tx.query("SELECT 1 FROM mass_intention_options WHERE kind = $1 AND lower(label) = lower($2)", [p.data.kind, p.data.label])).rowCount;
    if (dup) throw bad("Cette option existe déjà.");
    const row = (await tx.query(
      `INSERT INTO mass_intention_options(church_id,kind,label,sort_order) VALUES ($1,$2,$3, COALESCE((SELECT max(sort_order)+1 FROM mass_intention_options WHERE kind = $2),0)) RETURNING ${optCols}`,
      [a.churchId, p.data.kind, p.data.label])).rows[0];
    await audit(tx, a, "mass_option.create", "mass_option", row.id);
    return row;
  });
}
export async function updateMassOption(a: SessionInfo, id: string, raw: unknown) {
  requirePermission(a, "requests.read"); uuidOk(id);
  const p = OptionPatch.safeParse(raw);
  if (!p.success) throw bad(p.error.issues[0]?.message);
  const d = p.data;
  return withChurch(a.churchId, async (tx) => {
    const row = (await tx.query(
      `UPDATE mass_intention_options SET label = COALESCE($2,label), active = COALESCE($3,active), sort_order = COALESCE($4,sort_order) WHERE id = $1 RETURNING ${optCols}`,
      [id, d.label ?? null, d.active ?? null, d.sortOrder ?? null])).rows[0];
    if (!row) throw new AuthError(404, "Option introuvable.");
    await audit(tx, a, "mass_option.update", "mass_option", id);
    return row;
  }).catch((e) => { if ((e as { code?: string }).code === "23505") throw bad("Cette option existe déjà."); throw e; });
}
export async function deleteMassOption(a: SessionInfo, id: string) {
  requirePermission(a, "requests.read"); uuidOk(id);
  await withChurch(a.churchId, async (tx) => {
    const n = (await tx.query("DELETE FROM mass_intention_options WHERE id = $1", [id])).rowCount;
    if (!n) throw new AuthError(404, "Option introuvable.");
    await audit(tx, a, "mass_option.delete", "mass_option", id);
  });
}

const DateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((d) => new Date(d + "T00:00:00Z").toISOString().startsWith(d), "Date invalide.");
export const IntentionInput = z.object({
  typeId: z.string().uuid("Choisissez le type de messe."),
  circumstanceId: z.string().uuid().nullable().default(null),
  forWhom: z.string().trim().min(1, "Indiquez pour qui est la messe.").max(300),
  details: z.string().trim().max(2000).default(""),
  preferredDate: DateStr.nullable().default(null),
}).strict();

const mine = `id, type_label AS "typeLabel", circumstance_label AS "circumstanceLabel", for_whom AS "forWhom", details, preferred_date::text AS "preferredDate",
  status, scheduled_date::text AS "scheduledDate", response, created_at AS "createdAt"`;

export async function createMassIntention(a: SessionInfo, raw: unknown) {
  const p = IntentionInput.safeParse(raw);
  if (!p.success) throw bad(p.error.issues[0]?.message);
  if (!rateLimit(`mass:${a.churchId}:${a.userId}`, 10, 3600_000).ok) throw new AuthError(429, "Trop de demandes, réessayez plus tard.");
  const d = p.data;
  return withChurch(a.churchId, async (tx) => {
    await ensureDefaults(tx, a.churchId);
    const t = (await tx.query("SELECT label FROM mass_intention_options WHERE id = $1 AND kind = 'type' AND active", [d.typeId])).rows[0];
    if (!t) throw bad("Type de messe inconnu.");
    let circ = "";
    if (d.circumstanceId) {
      const c = (await tx.query("SELECT label FROM mass_intention_options WHERE id = $1 AND kind = 'circumstance' AND active", [d.circumstanceId])).rows[0];
      if (!c) throw bad("Circonstance inconnue.");
      circ = c.label;
    }
    if (d.preferredDate && d.preferredDate < new Date(Date.now() - 86400_000).toISOString().slice(0, 10)) throw bad("La date souhaitée est passée.");
    const row = (await tx.query(
      `INSERT INTO mass_intentions(church_id,user_id,type_label,circumstance_label,for_whom,details,preferred_date) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING ${mine}`,
      [a.churchId, a.userId, t.label, circ, d.forWhom, d.details, d.preferredDate])).rows[0];
    await audit(tx, a, "mass_intention.create", "mass_intention", row.id);   // jamais le contenu
    return row;
  });
}

export const myMassIntentions = (a: SessionInfo) => withChurch(a.churchId, async (tx) =>
  (await tx.query(`SELECT ${mine} FROM mass_intentions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100`, [a.userId])).rows);

const staffCols = `${mine}, (SELECT u.display_name FROM users u WHERE u.id = mass_intentions.user_id) AS "displayName"`;
/** Personnel (requests.read) : toutes les intentions. Chaque consultation est journalisée (données sensibles). */
export async function staffMassIntentions(a: SessionInfo) {
  requirePermission(a, "requests.read");
  return withChurch(a.churchId, async (tx) => {
    const rows = (await tx.query(`SELECT ${staffCols} FROM mass_intentions ORDER BY (status IN ('new','scheduled')) DESC, COALESCE(scheduled_date, preferred_date, created_at::date), created_at DESC LIMIT 500`)).rows;
    await audit(tx, a, "mass_intention.read", "mass_intention", null);
    return rows;
  });
}
const StaffPatch = z.object({ status: z.enum(["new", "scheduled", "celebrated", "cancelled"]), scheduledDate: DateStr.nullable(), response: z.string().trim().max(1000) }).partial().strict();
export async function updateMassIntention(a: SessionInfo, id: string, raw: unknown) {
  requirePermission(a, "requests.read"); uuidOk(id);
  const p = StaffPatch.safeParse(raw);
  if (!p.success) throw bad(p.error.issues[0]?.message);
  const d = p.data;
  return withChurch(a.churchId, async (tx) => {
    const row = (await tx.query(
      `UPDATE mass_intentions SET status = COALESCE($2,status), scheduled_date = CASE WHEN $3 THEN $4::date ELSE scheduled_date END, response = COALESCE($5,response), updated_at = now()
        WHERE id = $1 RETURNING ${staffCols}`, [id, d.status ?? null, "scheduledDate" in d, d.scheduledDate ?? null, d.response ?? null])).rows[0];
    if (!row) throw new AuthError(404, "Intention introuvable.");
    await audit(tx, a, "mass_intention.update", "mass_intention", id);
    return row;
  });
}
