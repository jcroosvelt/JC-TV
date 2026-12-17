import { z } from "zod";
import { withChurch } from "./db";
import { AuthError, requirePermission, type SessionInfo } from "./auth";

export const AnnouncementInput = z.object({
  title: z.string().trim().min(1).max(200),
  body: z.string().max(10000).default(""),
  urgent: z.boolean().default(false),
  status: z.enum(["draft", "published", "archived"]).default("draft"),
}).strict();
const Patch = AnnouncementInput.partial().strict();

const cols = "id, title, body, status, urgent, published_at AS \"publishedAt\", created_at AS \"createdAt\", updated_at AS \"updatedAt\"";

/** Les membres voient les annonces publiées ; content.write voit aussi brouillons et archives. */
export async function listAnnouncements(actor: SessionInfo, opts: { all?: boolean } = {}) {
  const all = !!opts.all && actor.permissions.includes("content.write");
  return withChurch(actor.churchId, async (tx) => (await tx.query(
    `SELECT ${cols} FROM announcements ${all ? "" : "WHERE status = 'published'"}
      ORDER BY urgent DESC, COALESCE(published_at, created_at) DESC LIMIT 200`)).rows);
}

export async function createAnnouncement(actor: SessionInfo, raw: unknown) {
  requirePermission(actor, "content.write");
  const p = AnnouncementInput.safeParse(raw);
  if (!p.success) throw new AuthError(400, p.error.issues[0]?.message ?? "Requête invalide.");
  const d = p.data;
  return withChurch(actor.churchId, async (tx) => {
    const row = (await tx.query(
      `INSERT INTO announcements(church_id,title,body,urgent,status,published_at,archived_at,created_by)
       VALUES ($1,$2,$3,$4,$5, CASE WHEN $5='published' THEN now() END, CASE WHEN $5='archived' THEN now() END, $6) RETURNING ${cols}`,
      [actor.churchId, d.title, d.body, d.urgent, d.status, actor.userId])).rows[0];
    await tx.query("INSERT INTO audit_logs(church_id,actor_user_id,action,entity,entity_id) VALUES ($1,$2,'announcement.create','announcement',$3)", [actor.churchId, actor.userId, row.id]);
    return row;
  });
}

export async function updateAnnouncement(actor: SessionInfo, id: string, raw: unknown) {
  requirePermission(actor, "content.write");
  if (!z.string().uuid().safeParse(id).success) throw new AuthError(404, "Annonce introuvable.");
  const p = Patch.safeParse(raw);
  if (!p.success) throw new AuthError(400, p.error.issues[0]?.message ?? "Requête invalide.");
  const d = p.data;
  return withChurch(actor.churchId, async (tx) => {
    const row = (await tx.query(
      `UPDATE announcements SET title = COALESCE($2,title), body = COALESCE($3,body), urgent = COALESCE($4,urgent),
         status = COALESCE($5,status),
         published_at = CASE WHEN COALESCE($5,status)='published' AND published_at IS NULL THEN now() ELSE published_at END,
         archived_at = CASE WHEN COALESCE($5,status)='archived' THEN COALESCE(archived_at, now()) ELSE NULL END,
         updated_at = now()
       WHERE id = $1 RETURNING ${cols}`, [id, d.title ?? null, d.body ?? null, d.urgent ?? null, d.status ?? null])).rows[0];
    if (!row) throw new AuthError(404, "Annonce introuvable.");
    await tx.query("INSERT INTO audit_logs(church_id,actor_user_id,action,entity,entity_id) VALUES ($1,$2,'announcement.update','announcement',$3)", [actor.churchId, actor.userId, id]);
    return row;
  });
}
