import { createHash, randomBytes } from "node:crypto";
import { withChurch, type Tx } from "./db";
import { hashPassword, verifyPassword, MIN_PASSWORD_LENGTH } from "./password";

export const SESSION_DAYS = 30;
export const MAX_FAILED_LOGINS = 5;
export const LOCK_MINUTES = 15;
export const INVITATION_DAYS = 7;

export class AuthError extends Error {
  constructor(public status: 400 | 401 | 403 | 404 | 409 | 429 | 502 | 503, message: string) { super(message); }
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const newToken = () => randomBytes(32).toString("base64url");
const normEmail = (e: string) => e.trim().toLowerCase();

export interface SessionInfo {
  sessionId: string; churchId: string; userId: string; email: string; displayName: string;
  role: string; permissions: string[];
}

async function audit(tx: Tx, churchId: string, actor: string | null, action: string, entity?: string, entityId?: string) {
  await tx.query("INSERT INTO audit_logs(church_id, actor_user_id, action, entity, entity_id) VALUES ($1,$2,$3,$4,$5)",
    [churchId, actor, action, entity ?? null, entityId ?? null]);
}

export async function createSession(tx: Tx, churchId: string, userId: string, client: string) {
  const token = newToken();
  const exp = new Date(Date.now() + SESSION_DAYS * 86400_000);
  await tx.query("INSERT INTO sessions(church_id,user_id,token_hash,client,expires_at) VALUES ($1,$2,$3,$4,$5)",
    [churchId, userId, sha256(token), client, exp]);
  return { token, expiresAt: exp };
}

export async function login(churchId: string, emailRaw: string, password: string, client = "web") {
  const email = normEmail(emailRaw);
  // Verrouillage temporaire : trop d'échecs récents pour cet e-mail dans cette église.
  // Les échecs sont enregistrés dans une transaction séparée pour survivre à un refus.
  const locked = await withChurch(churchId, async (tx) => {
    const r = await tx.query(
      `SELECT count(*)::int AS n FROM login_attempts WHERE email=$1 AND NOT succeeded AND created_at > now() - make_interval(mins => $2)
         AND created_at > COALESCE((SELECT max(created_at) FROM login_attempts WHERE email=$1 AND succeeded), '-infinity')`,
      [email, LOCK_MINUTES]);
    return r.rows[0].n >= MAX_FAILED_LOGINS;
  });
  if (locked) throw new AuthError(429, "Trop de tentatives. Réessayez plus tard.");

  const found = await withChurch(churchId, async (tx) => (await tx.query(
    `SELECT u.id, u.email, u.display_name, u.password_hash, m.status
       FROM users u JOIN memberships m ON m.user_id = u.id AND m.church_id = $2
      WHERE u.email = $1 AND u.archived_at IS NULL`, [email, churchId])).rows[0]);
  const ok = await verifyPassword(password, found?.password_hash ?? null);
  const allowed = ok && found?.status === "active";

  await withChurch(churchId, (tx) => tx.query("INSERT INTO login_attempts(church_id,email,succeeded) VALUES ($1,$2,$3)", [churchId, email, !!allowed]));
  if (!allowed) throw new AuthError(401, "Identifiants invalides.");  // message identique pour tous les cas

  return withChurch(churchId, async (tx) => {
    const s = await createSession(tx, churchId, found.id, client);
    await audit(tx, churchId, found.id, "auth.login", "user", found.id);
    return s;
  });
}

/** Valide un jeton de session pour CETTE église ; renvoie l'utilisateur, son rôle et ses permissions. */
export async function validateSession(churchId: string, token: string | undefined | null): Promise<SessionInfo | null> {
  if (!token) return null;
  return withChurch(churchId, async (tx) => {
    const r = await tx.query(
      `SELECT s.id AS sid, u.id AS uid, u.email, u.display_name, ro.id AS rid, ro.code AS role
         FROM sessions s
         JOIN users u ON u.id = s.user_id AND u.archived_at IS NULL
         JOIN memberships m ON m.user_id = u.id AND m.church_id = s.church_id AND m.status = 'active'
         JOIN roles ro ON ro.id = m.role_id AND ro.church_id = m.church_id
        WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now()`, [sha256(token)]);
    const row = r.rows[0];
    if (!row) return null;
    const perms = await tx.query("SELECT permission_code FROM role_permissions WHERE role_id = $1", [row.rid]);
    await tx.query("UPDATE sessions SET last_seen_at = now() WHERE id = $1", [row.sid]);
    return { sessionId: row.sid, churchId, userId: row.uid, email: row.email, displayName: row.display_name,
      role: row.role, permissions: perms.rows.map((p) => p.permission_code) };
  });
}

export async function logout(churchId: string, token: string) {
  await withChurch(churchId, (tx) => tx.query("UPDATE sessions SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL", [sha256(token)]));
}

export function requireSession(s: SessionInfo | null): SessionInfo {
  if (!s) throw new AuthError(401, "Authentification requise.");
  return s;
}

export function requirePermission(s: SessionInfo | null, code: string): SessionInfo {
  if (!s) throw new AuthError(401, "Authentification requise.");
  if (!s.permissions.includes(code)) throw new AuthError(403, "Permission refusée.");
  return s;
}

export async function createInvitation(actor: SessionInfo, emailRaw: string, roleCode: string) {
  requirePermission(actor, "members.manage");
  // Anti-élévation de privilèges : attribuer le rôle admin exige la permission church.manage.
  if (roleCode === "church_admin") requirePermission(actor, "church.manage");
  const token = newToken();
  return withChurch(actor.churchId, async (tx) => {
    const role = (await tx.query("SELECT id FROM roles WHERE code = $1", [roleCode])).rows[0];
    if (!role) throw new AuthError(404, "Rôle inconnu.");
    const exp = new Date(Date.now() + INVITATION_DAYS * 86400_000);
    const inv = (await tx.query(
      "INSERT INTO invitations(church_id,email,role_id,token_hash,invited_by,expires_at) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id",
      [actor.churchId, normEmail(emailRaw), role.id, sha256(token), actor.userId, exp])).rows[0];
    await audit(tx, actor.churchId, actor.userId, "invitation.create", "invitation", inv.id);
    return { token, invitationId: inv.id as string, expiresAt: exp };   // le jeton est envoyé par e-mail (Lot ultérieur)
  });
}

export async function acceptInvitation(churchId: string, token: string, displayName: string, password: string) {
  if (password.length < MIN_PASSWORD_LENGTH) throw new AuthError(400, `Mot de passe : ${MIN_PASSWORD_LENGTH} caractères minimum.`);
  const hash = await hashPassword(password);
  return withChurch(churchId, async (tx) => {
    const inv = (await tx.query(
      "SELECT id, email, role_id FROM invitations WHERE token_hash = $1 AND accepted_at IS NULL AND expires_at > now() FOR UPDATE",
      [sha256(token)])).rows[0];
    if (!inv) throw new AuthError(404, "Invitation invalide ou expirée.");
    let user = (await tx.query("SELECT id, password_hash FROM users WHERE email = $1", [inv.email])).rows[0];
    if (user) {
      // Compte existant : on exige son mot de passe actuel, on ne le remplace jamais.
      if (!(await verifyPassword(password, user.password_hash))) throw new AuthError(401, "Compte existant : mot de passe incorrect.");
    } else {
      user = (await tx.query("INSERT INTO users(email,display_name,password_hash) VALUES ($1,$2,$3) RETURNING id",
        [inv.email, displayName.trim() || inv.email, hash])).rows[0];
    }
    try {
      await tx.query("INSERT INTO memberships(church_id,user_id,role_id,status) VALUES ($1,$2,$3,'active')", [churchId, user.id, inv.role_id]);
    } catch { throw new AuthError(409, "Déjà membre de cette église."); }
    await tx.query("UPDATE invitations SET accepted_at = now() WHERE id = $1", [inv.id]);
    await audit(tx, churchId, user.id, "invitation.accept", "invitation", inv.id);
    return createSession(tx, churchId, user.id, "web");
  });
}
