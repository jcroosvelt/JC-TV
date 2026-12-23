import { z } from "zod";
import { withChurch, type Tx } from "./db";
import { pastoralAnswered } from "./auto-notify";
import { AuthError, requirePermission, type SessionInfo } from "./auth";
import { rateLimit } from "./rate-limit";

const bad = (m = "Requête invalide.") => new AuthError(400, m);
const uuid = z.string().uuid();
const audit = (tx: Tx, a: SessionInfo, action: string, entity: string, id: string | null) =>
  tx.query("INSERT INTO audit_logs(church_id,actor_user_id,action,entity,entity_id) VALUES ($1,$2,$3,$4,$5)", [a.churchId, a.userId, action, entity, id]);

/* ---------- Intentions de prière ---------- */
export const PrayerInput = z.object({
  body: z.string().trim().min(1, "Texte requis.").max(2000),
  category: z.enum(["general", "healing", "family", "thanksgiving", "other"]).default("general"),
  sharePublic: z.boolean().default(true),
}).strict();

const prayerOwn = `id, body, category, share_public AS "sharePublic", moderation, status, created_at AS "createdAt"`;

export async function createPrayerRequest(a: SessionInfo, raw: unknown) {
  const p = PrayerInput.safeParse(raw);
  if (!p.success) throw bad(p.error.issues[0]?.message);
  const d = p.data;
  return withChurch(a.churchId, async (tx) => {
    const row = (await tx.query(
      `INSERT INTO prayer_requests(church_id,user_id,body,category,share_public,moderation) VALUES ($1,$2,$3,$4,$5, CASE WHEN $5 THEN 'approved' ELSE 'none' END) RETURNING ${prayerOwn}`,
      [a.churchId, a.userId, d.body, d.category, d.sharePublic])).rows[0];
    if (d.sharePublic) await tx.query("INSERT INTO consent_records(church_id,user_id,purpose,granted,subject_id) VALUES ($1,$2,'public_prayer_sharing',true,$3)", [a.churchId, a.userId, row.id]);
    await audit(tx, a, "prayer_request.create", "prayer_request", row.id);   // jamais le contenu
    return row;
  });
}

/** Mur de prière : visible par tous les membres connectés (publication immédiate ; le personnel peut retirer une intention). */
export async function publicPrayerWall(a: SessionInfo) {
  return withChurch(a.churchId, async (tx) => (await tx.query(
    `SELECT p.id, p.body, p.category, p.created_at AS "createdAt", ${authorName("p.user_id")} AS author, p.user_id AS "authorId", ${hasAvatar("p.user_id")} AS "hasAvatar", (p.user_id = $1) AS mine,
            (SELECT count(*)::int FROM prayer_support s WHERE s.request_id = p.id) AS "supportCount",
            EXISTS (SELECT 1 FROM prayer_support s WHERE s.request_id = p.id AND s.user_id = $1) AS supported,
            (SELECT count(*)::int FROM prayer_comments c WHERE c.request_id = p.id) AS "commentCount"
       FROM prayer_requests p
      WHERE p.share_public AND p.moderation = 'approved' AND p.status <> 'archived' ORDER BY p.created_at DESC LIMIT 100`, [a.userId])).rows);
}

/** Nom montré aux autres : pseudo de l'église, sinon prénom (premier mot du nom affiché). */
const authorName = (col: string) =>
  `COALESCE((SELECT m.pseudo FROM memberships m WHERE m.user_id = ${col} AND m.church_id = app_current_church()), (SELECT split_part(u.display_name, ' ', 1) FROM users u WHERE u.id = ${col}))`;

const hasAvatar = (col: string) => `EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = ${col} AND m.church_id = app_current_church() AND m.avatar IS NOT NULL)`;

/** Photo d'un membre de la même église (isolation par church_id), sous forme d'octets ; null si absente. */
export async function memberAvatar(a: SessionInfo, userId: string): Promise<{ type: string; bytes: Buffer } | null> {
  if (!uuid.safeParse(userId).success) return null;
  const v: string | undefined = await withChurch(a.churchId, async (tx) =>
    (await tx.query("SELECT avatar FROM memberships WHERE user_id = $1 AND church_id = $2", [userId, a.churchId])).rows[0]?.avatar);
  const m = v ? /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(v) : null;
  return m ? { type: m[1]!, bytes: Buffer.from(m[2]!, "base64") } : null;
}

async function visibleRequest(tx: Tx, id: string) {
  if (!uuid.safeParse(id).success) throw new AuthError(404, "Intention introuvable.");
  const r = (await tx.query("SELECT id FROM prayer_requests WHERE id = $1 AND share_public AND moderation = 'approved' AND status <> 'archived'", [id])).rows[0];
  if (!r) throw new AuthError(404, "Intention introuvable.");
}

/** « Je vais prier pour vous » : on/off, idempotent. */
export async function setPrayerSupport(a: SessionInfo, id: string, raw: unknown) {
  const p = z.object({ on: z.boolean() }).strict().safeParse(raw);
  if (!p.success) throw bad();
  return withChurch(a.churchId, async (tx) => {
    await visibleRequest(tx, id);
    if (p.data.on) await tx.query("INSERT INTO prayer_support(church_id,request_id,user_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [a.churchId, id, a.userId]);
    else await tx.query("DELETE FROM prayer_support WHERE request_id = $1 AND user_id = $2", [id, a.userId]);
    return (await tx.query(`SELECT (SELECT count(*)::int FROM prayer_support WHERE request_id = $1) AS "supportCount", $2::boolean AS supported`, [id, p.data.on])).rows[0];
  });
}

export async function listPrayerComments(a: SessionInfo, id: string) {
  return withChurch(a.churchId, async (tx) => {
    await visibleRequest(tx, id);
    return (await tx.query(
      `SELECT c.id, c.body, c.created_at AS "createdAt", ${authorName("c.user_id")} AS author, c.user_id AS "authorId", ${hasAvatar("c.user_id")} AS "hasAvatar", (c.user_id = $2) AS mine
         FROM prayer_comments c WHERE c.request_id = $1 ORDER BY c.created_at LIMIT 300`, [id, a.userId])).rows;
  });
}

export async function addPrayerComment(a: SessionInfo, id: string, raw: unknown) {
  const p = z.object({ body: z.string().trim().min(1, "Commentaire vide.").max(500) }).strict().safeParse(raw);
  if (!p.success) throw bad(p.error.issues[0]?.message);
  if (!rateLimit(`prayer-comment:${a.churchId}:${a.userId}`, 20, 60_000).ok) throw new AuthError(429, "Trop de commentaires, patientez un instant.");
  return withChurch(a.churchId, async (tx) => {
    await visibleRequest(tx, id);
    const row = (await tx.query("INSERT INTO prayer_comments(church_id,request_id,user_id,body) VALUES ($1,$2,$3,$4) RETURNING id", [a.churchId, id, a.userId, p.data.body])).rows[0];
    await audit(tx, a, "prayer_comment.create", "prayer_comment", row.id);   // jamais le contenu
    return (await tx.query(`SELECT c.id, c.body, c.created_at AS "createdAt", ${authorName("c.user_id")} AS author, true AS mine FROM prayer_comments c WHERE c.id = $1`, [row.id])).rows[0];
  });
}

/** Personnel (requests.read) : tous les commentaires d'une intention, y compris si elle a été retirée du mur. */
export async function staffListPrayerComments(a: SessionInfo, id: string) {
  requirePermission(a, "requests.read");
  if (!uuid.safeParse(id).success) throw new AuthError(404, "Intention introuvable.");
  return withChurch(a.churchId, async (tx) => (await tx.query(
    `SELECT c.id, c.body, c.created_at AS "createdAt", ${authorName("c.user_id")} AS author
       FROM prayer_comments c WHERE c.request_id = $1 ORDER BY c.created_at LIMIT 300`, [id])).rows);
}

/** Suppression d'un commentaire : son auteur, ou le personnel autorisé (requests.read). */
export async function deletePrayerComment(a: SessionInfo, id: string) {
  if (!uuid.safeParse(id).success) throw new AuthError(404, "Commentaire introuvable.");
  const staff = a.permissions.includes("requests.read");
  return withChurch(a.churchId, async (tx) => {
    const r = await tx.query("DELETE FROM prayer_comments WHERE id = $1 AND ($3::boolean OR user_id = $2)", [id, a.userId, staff]);
    if (!r.rowCount) throw new AuthError(404, "Commentaire introuvable.");
    await audit(tx, a, "prayer_comment.delete", "prayer_comment", id);
    return { ok: true };
  });
}

export async function deleteMyPrayerRequest(a: SessionInfo, id: string) {
  if (!uuid.safeParse(id).success) throw new AuthError(404, "Intention introuvable.");
  return withChurch(a.churchId, async (tx) => {
    const r = await tx.query("DELETE FROM prayer_requests WHERE id = $1 AND user_id = $2", [id, a.userId]);
    if (!r.rowCount) throw new AuthError(404, "Intention introuvable.");
    await audit(tx, a, "prayer_request.delete", "prayer_request", id);
    return { ok: true };
  });
}

const PrayerStaffPatch = z.object({ status: z.enum(["new", "prayed", "archived"]), moderation: z.enum(["approved", "rejected"]) }).partial().strict();

export async function updatePrayerRequestStaff(a: SessionInfo, id: string, raw: unknown) {
  requirePermission(a, "requests.read");
  if (!uuid.safeParse(id).success) throw new AuthError(404, "Intention introuvable.");
  const p = PrayerStaffPatch.safeParse(raw);
  if (!p.success || Object.keys(p.data).length === 0) throw bad(p.success ? "Rien à modifier." : p.error.issues[0]?.message);
  return withChurch(a.churchId, async (tx) => {
    const cur = (await tx.query("SELECT share_public FROM prayer_requests WHERE id = $1 FOR UPDATE", [id])).rows[0];
    if (!cur) throw new AuthError(404, "Intention introuvable.");
    if (p.data.moderation && !cur.share_public) throw new AuthError(409, "L'auteur n'a pas consenti à un partage public.");
    await tx.query("UPDATE prayer_requests SET status = COALESCE($2,status), moderation = COALESCE($3,moderation), updated_at = now() WHERE id = $1", [id, p.data.status ?? null, p.data.moderation ?? null]);
    await audit(tx, a, "prayer_request.update", "prayer_request", id);
    return (await tx.query(`SELECT ${prayerOwn} FROM prayer_requests WHERE id = $1`, [id])).rows[0];
  });
}

/* ---------- Assistance pastorale ---------- */
export const PastoralInput = z.object({
  kind: z.enum(["appointment", "callback", "ceremony", "other"]),
  subject: z.string().trim().min(1, "Objet requis.").max(150),
  message: z.string().max(3000).default(""),
  contactPreference: z.enum(["app", "phone", "email"]).default("app"),
  contactValue: z.string().trim().max(120).default(""),
}).strict().refine((d) => d.contactPreference === "app" || d.contactValue.length > 0, { message: "Indiquez comment vous joindre." });

const pastoralOwn = `id, kind, subject, message, contact_preference AS "contactPreference", contact_value AS "contactValue", status, response, created_at AS "createdAt"`;

export async function createPastoralRequest(a: SessionInfo, raw: unknown) {
  const p = PastoralInput.safeParse(raw);
  if (!p.success) throw bad(p.error.issues[0]?.message);
  const d = p.data;
  return withChurch(a.churchId, async (tx) => {
    const row = (await tx.query(
      `INSERT INTO pastoral_requests(church_id,user_id,kind,subject,message,contact_preference,contact_value) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING ${pastoralOwn}`,
      [a.churchId, a.userId, d.kind, d.subject, d.message, d.contactPreference, d.contactValue])).rows[0];
    await audit(tx, a, "pastoral_request.create", "pastoral_request", row.id);
    return row;
  });
}

export async function cancelMyPastoralRequest(a: SessionInfo, id: string) {
  if (!uuid.safeParse(id).success) throw new AuthError(404, "Demande introuvable.");
  return withChurch(a.churchId, async (tx) => {
    const r = await tx.query("UPDATE pastoral_requests SET status = 'cancelled', updated_at = now() WHERE id = $1 AND user_id = $2 AND status IN ('new','scheduled')", [id, a.userId]);
    if (!r.rowCount) throw new AuthError(404, "Demande introuvable.");
    await audit(tx, a, "pastoral_request.cancel", "pastoral_request", id);
    return { ok: true };
  });
}

/** Mes demandes (intentions + pastorales) : visibles uniquement par leur auteur. */
export async function myRequests(a: SessionInfo) {
  return withChurch(a.churchId, async (tx) => ({
    prayer: (await tx.query(`SELECT ${prayerOwn} FROM prayer_requests WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100`, [a.userId])).rows,
    pastoral: (await tx.query(`SELECT ${pastoralOwn} FROM pastoral_requests WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100`, [a.userId])).rows,
  }));
}

const PastoralStaffPatch = z.object({ status: z.enum(["new", "scheduled", "done", "cancelled"]), response: z.string().max(3000) }).partial().strict();

export async function updatePastoralRequestStaff(a: SessionInfo, id: string, raw: unknown) {
  requirePermission(a, "requests.read");
  if (!uuid.safeParse(id).success) throw new AuthError(404, "Demande introuvable.");
  const p = PastoralStaffPatch.safeParse(raw);
  if (!p.success || Object.keys(p.data).length === 0) throw bad(p.success ? "Rien à modifier." : p.error.issues[0]?.message);
  let notice: { userId: string; state: string } | null = null;
  const result = await withChurch(a.churchId, async (tx) => {
    const before = (await tx.query("SELECT user_id, status, response FROM pastoral_requests WHERE id = $1 FOR UPDATE", [id])).rows[0];
    const r = await tx.query("UPDATE pastoral_requests SET status = COALESCE($2,status), response = COALESCE($3,response), handled_by = $4, updated_at = now() WHERE id = $1 RETURNING id",
      [id, p.data.status ?? null, p.data.response ?? null, a.userId]);
    if (!r.rowCount) throw new AuthError(404, "Demande introuvable.");
    await audit(tx, a, "pastoral_request.update", "pastoral_request", id);
    const row = (await tx.query(`SELECT ${pastoralOwn} FROM pastoral_requests WHERE id = $1`, [id])).rows[0];
    const answered = row.response && row.response !== before.response;
    if (before.user_id && (answered || (row.status !== before.status && ["scheduled", "done"].includes(row.status))))
      notice = { userId: before.user_id, state: `${row.status}|${row.response ?? ""}` };
    return row;
  });
  const n = notice as { userId: string; state: string } | null;
  if (n) await pastoralAnswered(a.churchId, id, n.userId, n.state);
  return result;
}

/** Boîte de réception du personnel autorisé. Chaque consultation est tracée. Les demandes annulées par leur auteur restent visibles. */
export async function inbox(a: SessionInfo) {
  requirePermission(a, "requests.read");
  return withChurch(a.churchId, async (tx) => {
    const prayer = (await tx.query(
      `SELECT p.id, p.body, p.category, p.share_public AS "sharePublic", p.moderation, p.status, p.created_at AS "createdAt", u.display_name AS "displayName"
         FROM prayer_requests p JOIN users u ON u.id = p.user_id WHERE p.status <> 'archived' ORDER BY p.created_at DESC LIMIT 200`)).rows;
    const pastoral = (await tx.query(
      `SELECT r.id, r.kind, r.subject, r.message, r.contact_preference AS "contactPreference", r.contact_value AS "contactValue", r.status, r.response,
              r.created_at AS "createdAt", u.display_name AS "displayName", u.email
         FROM pastoral_requests r JOIN users u ON u.id = r.user_id WHERE r.status IN ('new','scheduled') ORDER BY r.created_at LIMIT 200`)).rows;
    await audit(tx, a, "requests.inbox.read", "requests", null);
    return { prayer, pastoral };
  });
}

/** Conservation limitée : supprime les demandes dont la date de conservation est dépassée. À planifier (Lot 11). */
export async function purgeExpiredRequests(churchId: string) {
  return withChurch(churchId, async (tx) => {
    const p = await tx.query("DELETE FROM prayer_requests WHERE delete_after < now()");
    const r = await tx.query("DELETE FROM pastoral_requests WHERE delete_after < now()");
    await tx.query("INSERT INTO audit_logs(church_id,action,entity,metadata) VALUES ($1,'requests.purge','requests',$2)", [churchId, JSON.stringify({ prayer: p.rowCount, pastoral: r.rowCount })]);
    return { prayer: p.rowCount ?? 0, pastoral: r.rowCount ?? 0 };
  });
}
