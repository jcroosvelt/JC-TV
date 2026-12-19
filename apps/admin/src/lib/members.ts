import { z } from "zod";
import { withChurch, type Tx } from "./db";
import { AuthError, requirePermission, type SessionInfo } from "./auth";

const uuid = z.string().uuid();
const audit = (tx: Tx, a: SessionInfo, action: string, id: string, metadata: object) =>
  tx.query("INSERT INTO audit_logs(church_id,actor_user_id,action,entity,entity_id,metadata) VALUES ($1,$2,$3,'user',$4,$5)", [a.churchId, a.userId, action, id, JSON.stringify(metadata)]);

/** Rôles de l'église avec leurs permissions. */
export async function listRoles(actor: SessionInfo) {
  requirePermission(actor, "members.manage");
  return withChurch(actor.churchId, async (tx) => (await tx.query(
    `SELECT r.code, r.label, COALESCE(array_agg(rp.permission_code ORDER BY rp.permission_code) FILTER (WHERE rp.permission_code IS NOT NULL), '{}') AS permissions
       FROM roles r LEFT JOIN role_permissions rp ON rp.role_id = r.id GROUP BY r.id ORDER BY r.label`)).rows as { code: string; label: string; permissions: string[] }[]);
}

/** Membres de l'église (100 maximum, recherche par nom, e-mail ou pseudo). Aucun secret n'est renvoyé. */
export async function listMembers(actor: SessionInfo, search = "") {
  requirePermission(actor, "members.manage");
  const q = `%${search.trim().replace(/[\\%_]/g, "\\$&").slice(0, 80)}%`;
  return withChurch(actor.churchId, async (tx) => (await tx.query(
    `SELECT u.id, u.email, u.display_name AS "displayName", m.pseudo, m.status, r.code AS role, r.label AS "roleLabel", m.created_at AS "joinedAt", (u.id = $2) AS me
       FROM memberships m JOIN users u ON u.id = m.user_id JOIN roles r ON r.id = m.role_id
      WHERE ($1 = '%%' OR u.email ILIKE $1 OR u.display_name ILIKE $1 OR m.pseudo ILIKE $1)
      ORDER BY (r.code = 'member'), r.label, u.display_name LIMIT 100`, [q, actor.userId])).rows);
}

const Patch = z.object({ role: z.string().min(1).max(40).optional(), status: z.enum(["active", "suspended"]).optional() }).strict();

/** Change le rôle et/ou suspend un membre. Garde-fous : jamais soi-même ; jamais un rôle plus puissant que le sien (pas d'élévation de privilèges). */
export async function updateMember(actor: SessionInfo, userId: string, raw: unknown) {
  requirePermission(actor, "members.manage");
  const p = Patch.safeParse(raw);
  if (!uuid.safeParse(userId).success || !p.success || Object.keys(p.data).length === 0) throw new AuthError(400, "Requête invalide.");
  if (userId === actor.userId) throw new AuthError(403, "Vous ne pouvez pas modifier votre propre rôle ou accès.");
  const mine = new Set(actor.permissions);
  const within = (perms: string[]) => perms.every((x) => mine.has(x));
  return withChurch(actor.churchId, async (tx) => {
    const cur = (await tx.query(
      `SELECT m.status, r.code, COALESCE(array_agg(rp.permission_code) FILTER (WHERE rp.permission_code IS NOT NULL), '{}') AS perms
         FROM memberships m JOIN roles r ON r.id = m.role_id LEFT JOIN role_permissions rp ON rp.role_id = r.id
        WHERE m.user_id = $1 AND m.church_id = $2 GROUP BY m.status, r.code`, [userId, actor.churchId])).rows[0] as { status: string; code: string; perms: string[] } | undefined;
    if (!cur) throw new AuthError(404, "Membre introuvable.");
    if (!within(cur.perms)) throw new AuthError(403, "Ce membre a plus de droits que vous : vous ne pouvez pas le modifier.");
    if (p.data.role !== undefined && p.data.role !== cur.code) {
      const role = (await tx.query(
        `SELECT r.id, COALESCE(array_agg(rp.permission_code) FILTER (WHERE rp.permission_code IS NOT NULL), '{}') AS perms
           FROM roles r LEFT JOIN role_permissions rp ON rp.role_id = r.id WHERE r.code = $1 GROUP BY r.id`, [p.data.role])).rows[0] as { id: string; perms: string[] } | undefined;
      if (!role) throw new AuthError(400, "Rôle inconnu.");
      if (!within(role.perms)) throw new AuthError(403, "Vous ne pouvez pas attribuer un rôle plus puissant que le vôtre.");
      await tx.query("UPDATE memberships SET role_id = $3 WHERE user_id = $1 AND church_id = $2", [userId, actor.churchId, role.id]);
      await audit(tx, actor, "member.role_change", userId, { from: cur.code, to: p.data.role });
    }
    if (p.data.status !== undefined && p.data.status !== cur.status) {
      await tx.query("UPDATE memberships SET status = $3 WHERE user_id = $1 AND church_id = $2", [userId, actor.churchId, p.data.status]);
      if (p.data.status === "suspended") await tx.query("UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL", [userId]);
      await audit(tx, actor, p.data.status === "suspended" ? "member.suspend" : "member.reactivate", userId, {});
    }
    return { ok: true };
  });
}
