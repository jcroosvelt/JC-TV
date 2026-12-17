import { z } from "zod";
import { withChurch } from "./db";
import { AuthError, requirePermission, type SessionInfo } from "./auth";

export const GroupInput = z.object({
  name: z.string().trim().min(1).max(150),
  kind: z.enum(["group", "ministry"]).default("group"),
  description: z.string().max(5000).default(""),
  schedule: z.string().trim().max(300).default(""),
  location: z.string().trim().max(300).default(""),
  contact: z.string().trim().max(300).default(""),
  status: z.enum(["draft", "published", "archived"]).default("draft"),
}).strict();
const Patch = GroupInput.partial().strict();
const cols = "id, name, kind, description, schedule, location, contact, status";
const bad = (m = "Requête invalide.") => new AuthError(400, m);

export async function listGroups(actor: SessionInfo, opts: { all?: boolean } = {}) {
  const all = !!opts.all && actor.permissions.includes("content.write");
  return withChurch(actor.churchId, async (tx) => (await tx.query(
    `SELECT ${cols} FROM church_groups ${all ? "" : "WHERE status = 'published'"} ORDER BY kind, name LIMIT 300`)).rows);
}

export async function createGroup(actor: SessionInfo, raw: unknown) {
  requirePermission(actor, "content.write");
  const p = GroupInput.safeParse(raw);
  if (!p.success) throw bad(p.error.issues[0]?.message);
  const d = p.data;
  return withChurch(actor.churchId, async (tx) => {
    const row = (await tx.query(
      `INSERT INTO church_groups(church_id,name,kind,description,schedule,location,contact,status,created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING ${cols}`,
      [actor.churchId, d.name, d.kind, d.description, d.schedule, d.location, d.contact, d.status, actor.userId])).rows[0];
    await tx.query("INSERT INTO audit_logs(church_id,actor_user_id,action,entity,entity_id) VALUES ($1,$2,'group.create','group',$3)", [actor.churchId, actor.userId, row.id]);
    return row;
  });
}

export async function updateGroup(actor: SessionInfo, id: string, raw: unknown) {
  requirePermission(actor, "content.write");
  if (!z.string().uuid().safeParse(id).success) throw new AuthError(404, "Groupe introuvable.");
  const p = Patch.safeParse(raw);
  if (!p.success) throw bad(p.error.issues[0]?.message);
  const d = p.data;
  return withChurch(actor.churchId, async (tx) => {
    const row = (await tx.query(
      `UPDATE church_groups SET name = COALESCE($2,name), kind = COALESCE($3,kind), description = COALESCE($4,description),
         schedule = COALESCE($5,schedule), location = COALESCE($6,location), contact = COALESCE($7,contact),
         status = COALESCE($8,status), updated_at = now() WHERE id = $1 RETURNING ${cols}`,
      [id, d.name ?? null, d.kind ?? null, d.description ?? null, d.schedule ?? null, d.location ?? null, d.contact ?? null, d.status ?? null])).rows[0];
    if (!row) throw new AuthError(404, "Groupe introuvable.");
    await tx.query("INSERT INTO audit_logs(church_id,actor_user_id,action,entity,entity_id) VALUES ($1,$2,'group.update','group',$3)", [actor.churchId, actor.userId, id]);
    return row;
  });
}
