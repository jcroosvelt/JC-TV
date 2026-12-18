import { z } from "zod";
import { withChurch, type Tx } from "./db";
import { AuthError, requirePermission, type SessionInfo } from "./auth";

const bad = (m = "Requête invalide.") => new AuthError(400, m);
const uuid = z.string().uuid();
const nf = (m: string) => new AuthError(404, m);
const audit = (tx: Tx, a: SessionInfo, action: string, entity: string, id: string | null) =>
  tx.query("INSERT INTO audit_logs(church_id,actor_user_id,action,entity,entity_id) VALUES ($1,$2,$3,$4,$5)", [a.churchId, a.userId, action, entity, id]);

export const CHAT_RULES = "Soyez respectueux : pas d'insultes, de moqueries, de spam ni de publicité. Les messages peuvent être signalés et masqués par les modérateurs.";
const MIN_INTERVAL_MS = 2000;

/** Sanction active (mute ou ban) d'un membre : null si aucune. */
async function activeSanction(tx: Tx, userId: string): Promise<{ kind: "mute" | "ban"; expiresAt: string | null } | null> {
  const r = (await tx.query(
    `SELECT kind, expires_at AS "expiresAt" FROM chat_sanctions
      WHERE user_id = $1 AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now())
      ORDER BY (kind = 'ban') DESC, created_at DESC LIMIT 1`, [userId])).rows[0];
  return r ?? null;
}
const sanctionError = (s: { kind: string }) => new AuthError(403, s.kind === "ban" ? "Vous n'avez plus accès au chat." : "Vous êtes temporairement en lecture seule.");

async function liveMedia(tx: Tx, mediaId: string) {
  if (!uuid.safeParse(mediaId).success) throw nf("Direct introuvable.");
  const m = (await tx.query("SELECT id, live_status FROM media_items WHERE id = $1 AND kind = 'live' AND status = 'published'", [mediaId])).rows[0];
  if (!m) throw nf("Direct introuvable.");
  return m as { id: string; live_status: string };
}

const Post = z.object({ body: z.string().trim().min(1, "Message vide.").max(500, "500 caractères maximum.") }).strict();

export async function postMessage(a: SessionInfo, mediaId: string, raw: unknown) {
  const p = Post.safeParse(raw);
  if (!p.success) throw bad(p.error.issues[0]?.message);
  return withChurch(a.churchId, async (tx) => {
    const m = await liveMedia(tx, mediaId);
    if (m.live_status !== "live") throw new AuthError(409, "Le chat n'est ouvert que pendant le direct.");
    const s = await activeSanction(tx, a.userId);
    if (s) throw sanctionError(s);
    const last = (await tx.query("SELECT created_at FROM live_chat_messages WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1", [a.userId])).rows[0];
    if (last && Date.now() - new Date(last.created_at).getTime() < MIN_INTERVAL_MS) throw new AuthError(429, "Doucement : un message toutes les 2 secondes.");
    const name = (await tx.query("SELECT display_name FROM users WHERE id = $1", [a.userId])).rows[0]?.display_name ?? "Membre";
    return (await tx.query(
      `INSERT INTO live_chat_messages(church_id,media_id,user_id,author_name,body) VALUES ($1,$2,$3,$4,$5)
       RETURNING id, author_name AS "authorName", user_id AS "userId", body, created_at AS "createdAt"`, [a.churchId, mediaId, a.userId, name, p.data.body])).rows[0];
  });
}

/** Messages visibles, sans ceux des membres que j'ai bloqués. `after` = date ISO du dernier message reçu (sondage régulier). */
export async function listMessages(a: SessionInfo, mediaId: string, after?: string | null) {
  // `after` = champ `cursor` du dernier message (précision à la microseconde : une Date JavaScript la perdrait et renverrait le message en double).
  if (after && !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,6})?Z$/.test(after)) throw bad("Curseur invalide.");
  return withChurch(a.churchId, async (tx) => {
    const m = await liveMedia(tx, mediaId);
    const s = await activeSanction(tx, a.userId);
    if (s?.kind === "ban") throw sanctionError(s);
    const rows = (await tx.query(
      `SELECT * FROM (SELECT id, author_name AS "authorName", user_id AS "userId", body, created_at AS "createdAt",
                to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor FROM live_chat_messages l
         WHERE media_id = $1 AND status = 'visible' AND ($2::timestamptz IS NULL OR created_at > $2)
           AND NOT EXISTS (SELECT 1 FROM chat_user_blocks b WHERE b.blocker_id = $3 AND b.blocked_id = l.user_id)
         ORDER BY created_at DESC LIMIT 100) t ORDER BY "createdAt"`, [mediaId, after ?? null, a.userId])).rows;
    return { open: m.live_status === "live", canPost: m.live_status === "live" && !s, muted: s?.kind === "mute", rules: CHAT_RULES, messages: rows };
  });
}

/* ---------- Blocage entre membres ---------- */
export async function blockUser(a: SessionInfo, userId: string) {
  if (!uuid.safeParse(userId).success) throw nf("Membre introuvable.");
  if (userId === a.userId) throw bad("Vous ne pouvez pas vous bloquer vous-même.");
  await withChurch(a.churchId, async (tx) => {
    if (!(await tx.query("SELECT 1 FROM memberships WHERE user_id = $1", [userId])).rowCount) throw nf("Membre introuvable.");
    await tx.query("INSERT INTO chat_user_blocks(church_id,blocker_id,blocked_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [a.churchId, a.userId, userId]);
  });
  return { ok: true };
}
export async function unblockUser(a: SessionInfo, userId: string) {
  if (!uuid.safeParse(userId).success) throw nf("Membre introuvable.");
  await withChurch(a.churchId, (tx) => tx.query("DELETE FROM chat_user_blocks WHERE blocker_id = $1 AND blocked_id = $2", [a.userId, userId]));
  return { ok: true };
}

/* ---------- Signalement ---------- */
const Report = z.object({ reason: z.enum(["abuse", "spam", "inappropriate", "other"]), details: z.string().trim().max(500).default("") }).strict();
export async function reportMessage(a: SessionInfo, messageId: string, raw: unknown) {
  if (!uuid.safeParse(messageId).success) throw nf("Message introuvable.");
  const p = Report.safeParse(raw);
  if (!p.success) throw bad("Signalement invalide.");
  return withChurch(a.churchId, async (tx) => {
    const m = (await tx.query("SELECT user_id FROM live_chat_messages WHERE id = $1", [messageId])).rows[0];
    if (!m) throw nf("Message introuvable.");
    if (m.user_id === a.userId) throw bad("Vous ne pouvez pas signaler votre propre message.");
    await tx.query(
      "INSERT INTO moderation_reports(church_id,message_id,reporter_id,reason,details) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (message_id, reporter_id) DO NOTHING",
      [a.churchId, messageId, a.userId, p.data.reason, p.data.details]);
    await audit(tx, a, "chat.report", "chat_message", messageId);
    return { ok: true };
  });
}

/* ---------- Modération (moderation.write) ---------- */
export async function listReports(a: SessionInfo) {
  requirePermission(a, "moderation.write");
  return withChurch(a.churchId, async (tx) => (await tx.query(
    `SELECT r.id, r.reason, r.details, r.created_at AS "createdAt", m.id AS "messageId", m.body, m.status AS "messageStatus", m.author_name AS "authorName", m.user_id AS "authorId",
            (SELECT count(*)::int FROM moderation_reports x WHERE x.message_id = m.id) AS "reportCount"
       FROM moderation_reports r JOIN live_chat_messages m ON m.id = r.message_id AND m.church_id = r.church_id
      WHERE r.status = 'open' ORDER BY r.created_at LIMIT 200`)).rows);
}

const Handle = z.object({
  action: z.enum(["hide", "dismiss"]),
  sanction: z.object({ kind: z.enum(["mute", "ban"]), hours: z.number().int().min(1).max(24 * 365).nullable().default(null), reason: z.string().trim().min(1).max(300) }).strict().optional(),
}).strict();

async function addSanction(tx: Tx, a: SessionInfo, userId: string, s: { kind: "mute" | "ban"; hours: number | null; reason: string }) {
  if (userId === a.userId) throw bad("Vous ne pouvez pas vous sanctionner vous-même.");
  const row = (await tx.query(
    `INSERT INTO chat_sanctions(church_id,user_id,kind,reason,expires_at,created_by)
     VALUES ($1,$2,$3,$4, CASE WHEN $5::int IS NULL THEN NULL ELSE now() + make_interval(hours => $5::int) END, $6)
     RETURNING id, user_id AS "userId", kind, reason, expires_at AS "expiresAt", created_at AS "createdAt"`, [a.churchId, userId, s.kind, s.reason, s.hours, a.userId])).rows[0];
  await audit(tx, a, "chat.sanction", "chat_sanction", row.id);
  return row;
}

export async function handleReport(a: SessionInfo, reportId: string, raw: unknown) {
  requirePermission(a, "moderation.write");
  if (!uuid.safeParse(reportId).success) throw nf("Signalement introuvable.");
  const p = Handle.safeParse(raw);
  if (!p.success) throw bad(p.error.issues[0]?.message);
  const { action, sanction } = p.data;
  if (action === "dismiss" && sanction) throw bad("Pas de sanction quand le signalement est rejeté.");
  return withChurch(a.churchId, async (tx) => {
    const r = (await tx.query(
      `SELECT r.message_id, m.user_id FROM moderation_reports r JOIN live_chat_messages m ON m.id = r.message_id AND m.church_id = r.church_id
        WHERE r.id = $1 AND r.status = 'open' FOR UPDATE OF r`, [reportId])).rows[0];
    if (!r) throw nf("Signalement introuvable.");
    let sanctionRow = null;
    if (action === "hide") {
      await tx.query("UPDATE live_chat_messages SET status = 'hidden', hidden_by = $2 WHERE id = $1", [r.message_id, a.userId]);
      await tx.query("UPDATE moderation_reports SET status = 'actioned', handled_by = $2, handled_at = now() WHERE message_id = $1 AND status = 'open'", [r.message_id, a.userId]);
      if (sanction && r.user_id) sanctionRow = await addSanction(tx, a, r.user_id, sanction);
    } else {
      await tx.query("UPDATE moderation_reports SET status = 'dismissed', handled_by = $2, handled_at = now() WHERE id = $1", [reportId, a.userId]);
    }
    await audit(tx, a, `chat.report.${action}`, "moderation_report", reportId);
    return { status: action === "hide" ? "actioned" : "dismissed", sanction: sanctionRow };
  });
}

/** Un modérateur peut masquer un message sans passer par un signalement (ex. pendant le direct). */
export async function hideMessage(a: SessionInfo, messageId: string) {
  requirePermission(a, "moderation.write");
  if (!uuid.safeParse(messageId).success) throw nf("Message introuvable.");
  return withChurch(a.churchId, async (tx) => {
    const n = (await tx.query("UPDATE live_chat_messages SET status = 'hidden', hidden_by = $2 WHERE id = $1 RETURNING id", [messageId, a.userId])).rowCount;
    if (!n) throw nf("Message introuvable.");
    await audit(tx, a, "chat.hide", "chat_message", messageId);
    return { ok: true };
  });
}

const SanctionInput = z.object({ userId: z.string().uuid(), kind: z.enum(["mute", "ban"]), hours: z.number().int().min(1).max(24 * 365).nullable().default(null), reason: z.string().trim().min(1).max(300) }).strict();
export async function createSanction(a: SessionInfo, raw: unknown) {
  requirePermission(a, "moderation.write");
  const p = SanctionInput.safeParse(raw);
  if (!p.success) throw bad(p.error.issues[0]?.message);
  return withChurch(a.churchId, async (tx) => {
    if (!(await tx.query("SELECT 1 FROM memberships WHERE user_id = $1", [p.data.userId])).rowCount) throw nf("Membre introuvable.");
    return addSanction(tx, a, p.data.userId, p.data);
  });
}

export async function listSanctions(a: SessionInfo) {
  requirePermission(a, "moderation.write");
  return withChurch(a.churchId, async (tx) => (await tx.query(
    `SELECT s.id, s.user_id AS "userId", u.display_name AS "displayName", s.kind, s.reason, s.expires_at AS "expiresAt", s.created_at AS "createdAt"
       FROM chat_sanctions s JOIN users u ON u.id = s.user_id
      WHERE s.revoked_at IS NULL AND (s.expires_at IS NULL OR s.expires_at > now()) ORDER BY s.created_at DESC LIMIT 200`)).rows);
}

export async function revokeSanction(a: SessionInfo, id: string) {
  requirePermission(a, "moderation.write");
  if (!uuid.safeParse(id).success) throw nf("Sanction introuvable.");
  return withChurch(a.churchId, async (tx) => {
    const n = (await tx.query("UPDATE chat_sanctions SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL RETURNING id", [id])).rowCount;
    if (!n) throw nf("Sanction introuvable.");
    await audit(tx, a, "chat.sanction.revoke", "chat_sanction", id);
    return { ok: true };
  });
}

/** Conservation proportionnée : messages de plus de 30 jours supprimés, sauf s'ils font l'objet d'un signalement encore ouvert. */
export async function purgeChat(churchId: string) {
  return withChurch(churchId, async (tx) => (await tx.query(
    `DELETE FROM live_chat_messages m WHERE m.created_at < now() - interval '30 days'
        AND NOT EXISTS (SELECT 1 FROM moderation_reports r WHERE r.message_id = m.id AND r.status = 'open')`)).rowCount ?? 0);
}
