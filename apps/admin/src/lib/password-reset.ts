import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { withChurch, type Tx } from "./db";
import { AuthError, requirePermission, type SessionInfo } from "./auth";
import { hashPassword, MIN_PASSWORD_LENGTH } from "./password";
import { rateLimit } from "./rate-limit";

export const RESET_HOURS = 24;
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const audit = (tx: Tx, churchId: string, actor: string | null, action: string, userId: string) =>
  tx.query("INSERT INTO audit_logs(church_id,actor_user_id,action,entity,entity_id) VALUES ($1,$2,$3,'user',$4)", [churchId, actor, action, userId]);

/** Le fidèle signale qu'il a oublié son mot de passe. Réponse toujours identique : on ne révèle jamais si l'e-mail existe. */
export async function requestPasswordReset(churchId: string, emailRaw: string): Promise<void> {
  const email = emailRaw.trim().toLowerCase();
  if (!z.string().email().max(254).safeParse(email).success) throw new AuthError(400, "Adresse e-mail invalide.");
  if (!rateLimit(`pwreset:${churchId}:${email}`, 3, 3_600_000).ok) return;      // silencieux : pas de signal exploitable
  await withChurch(churchId, async (tx) => {
    const u = (await tx.query(
      `SELECT u.id FROM users u JOIN memberships m ON m.user_id = u.id AND m.church_id = $2 AND m.status = 'active' WHERE u.email = $1 AND u.archived_at IS NULL`,
      [email, churchId])).rows[0];
    if (!u) return;
    const open = (await tx.query("SELECT 1 FROM password_reset_requests WHERE user_id = $1 AND status = 'pending'", [u.id])).rows[0];
    if (open) return;
    await tx.query("INSERT INTO password_reset_requests(church_id,user_id) VALUES ($1,$2)", [churchId, u.id]);
    await audit(tx, churchId, u.id, "auth.password_reset_requested", u.id);
  });
}

/** Demandes à traiter (en attente) et liens déjà générés mais pas encore utilisés. */
export async function listResetRequests(actor: SessionInfo) {
  requirePermission(actor, "members.manage");
  return withChurch(actor.churchId, async (tx) => (await tx.query(
    `SELECT r.id, r.status, r.created_at AS "createdAt", r.expires_at AS "expiresAt", u.id AS "userId", u.email, u.display_name AS "displayName"
       FROM password_reset_requests r JOIN users u ON u.id = r.user_id
      WHERE r.status IN ('pending','issued') ORDER BY r.created_at DESC LIMIT 100`)).rows);
}

/**
 * Génère un lien à usage unique pour un membre (à partir d'une demande ou directement par son identifiant).
 * Garde-fous : jamais pour soi-même, jamais pour quelqu'un qui a plus de droits que soi (sinon prise de contrôle d'un compte administrateur).
 */
export async function issueResetLink(actor: SessionInfo, target: { requestId?: string; userId?: string }) {
  requirePermission(actor, "members.manage");
  const ids = z.object({ requestId: z.string().uuid().optional(), userId: z.string().uuid().optional() }).refine((v) => !!v.requestId !== !!v.userId).safeParse(target);
  if (!ids.success) throw new AuthError(400, "Requête invalide.");
  const mine = new Set(actor.permissions);
  return withChurch(actor.churchId, async (tx) => {
    let userId = ids.data.userId; let requestId = ids.data.requestId;
    if (requestId) {
      const r = (await tx.query("SELECT user_id FROM password_reset_requests WHERE id = $1 AND status IN ('pending','issued') FOR UPDATE", [requestId])).rows[0];
      if (!r) throw new AuthError(404, "Demande introuvable ou déjà traitée.");
      userId = r.user_id;
    }
    if (userId === actor.userId) throw new AuthError(403, "Pour votre propre mot de passe, utilisez la page Profil.");
    const perms: string[] = (await tx.query(
      `SELECT COALESCE(array_agg(rp.permission_code) FILTER (WHERE rp.permission_code IS NOT NULL), '{}') AS perms
         FROM memberships m JOIN role_permissions rp ON rp.role_id = m.role_id WHERE m.user_id = $1 AND m.church_id = $2`, [userId, actor.churchId])).rows[0]?.perms ?? [];
    const member = (await tx.query("SELECT 1 FROM memberships WHERE user_id = $1 AND church_id = $2 AND status = 'active'", [userId, actor.churchId])).rows[0];
    if (!member) throw new AuthError(404, "Membre introuvable.");
    if (!perms.every((p) => mine.has(p))) throw new AuthError(403, "Ce membre a plus de droits que vous : vous ne pouvez pas réinitialiser son mot de passe.");
    const token = randomBytes(32).toString("base64url");
    const exp = new Date(Date.now() + RESET_HOURS * 3_600_000);
    await tx.query("UPDATE password_reset_requests SET status = 'dismissed', handled_at = now() WHERE user_id = $1 AND status = 'issued' AND id IS DISTINCT FROM $2", [userId, requestId ?? null]);
    if (requestId) await tx.query("UPDATE password_reset_requests SET status = 'issued', token_hash = $2, expires_at = $3, handled_by = $4, handled_at = now() WHERE id = $1", [requestId, sha256(token), exp, actor.userId]);
    else requestId = (await tx.query("INSERT INTO password_reset_requests(church_id,user_id,status,token_hash,expires_at,handled_by,handled_at) VALUES ($1,$2,'issued',$3,$4,$5,now()) RETURNING id", [actor.churchId, userId, sha256(token), exp, actor.userId])).rows[0].id;
    await audit(tx, actor.churchId, actor.userId, "auth.password_reset_issued", userId!);
    return { requestId: requestId!, token, expiresAt: exp };      // le jeton n'est montré qu'une fois ; seule son empreinte est conservée
  });
}

export async function dismissResetRequest(actor: SessionInfo, requestId: string) {
  requirePermission(actor, "members.manage");
  if (!z.string().uuid().safeParse(requestId).success) throw new AuthError(404, "Demande introuvable.");
  await withChurch(actor.churchId, async (tx) => {
    const r = await tx.query("UPDATE password_reset_requests SET status = 'dismissed', handled_by = $2, handled_at = now() WHERE id = $1 AND status IN ('pending','issued')", [requestId, actor.userId]);
    if (!r.rowCount) throw new AuthError(404, "Demande introuvable ou déjà traitée.");
  });
}

/** Le fidèle choisit son nouveau mot de passe avec le lien : usage unique, 24 h, ferme toutes ses sessions et lève le verrouillage. */
export async function resetPasswordWithToken(churchId: string, token: string, password: string) {
  if (password.length < MIN_PASSWORD_LENGTH) throw new AuthError(400, `Mot de passe : ${MIN_PASSWORD_LENGTH} caractères minimum.`);
  const hash = await hashPassword(password);
  await withChurch(churchId, async (tx) => {
    const r = (await tx.query(
      `SELECT r.id, r.user_id, u.email FROM password_reset_requests r JOIN users u ON u.id = r.user_id
        WHERE r.token_hash = $1 AND r.status = 'issued' AND r.expires_at > now() FOR UPDATE OF r`, [sha256(token)])).rows[0];
    if (!r) throw new AuthError(404, "Lien invalide ou expiré. Demandez-en un nouveau à l'administrateur.");
    await tx.query("UPDATE users SET password_hash = $2, updated_at = now() WHERE id = $1", [r.user_id, hash]);
    await tx.query("UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL", [r.user_id]);
    await tx.query("UPDATE password_reset_requests SET status = 'done', handled_at = now() WHERE id = $1", [r.id]);
    await tx.query("INSERT INTO login_attempts(church_id,email,succeeded) VALUES ($1,$2,true)", [churchId, r.email]);   // lève un éventuel verrouillage
    await audit(tx, churchId, r.user_id, "auth.password_reset_done", r.user_id);
  });
}
