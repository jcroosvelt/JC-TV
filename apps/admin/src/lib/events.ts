import { z } from "zod";
import { withChurch } from "./db";
import { AuthError, requirePermission, type SessionInfo } from "./auth";

const isoDate = z.string().datetime({ offset: true });
export const EventInput = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(10000).default(""),
  location: z.string().trim().max(300).default(""),
  startsAt: isoDate,
  endsAt: isoDate.nullable().default(null),
  capacity: z.number().int().min(1).max(100000).nullable().default(null),
  registrationOpen: z.boolean().default(false),
  status: z.enum(["draft", "published", "cancelled"]).default("draft"),
}).strict().refine((d) => !d.endsAt || new Date(d.endsAt) >= new Date(d.startsAt), { message: "La fin doit suivre le début." });
const Patch = z.object({
  title: z.string().trim().min(1).max(200), description: z.string().max(10000), location: z.string().trim().max(300),
  startsAt: isoDate, endsAt: isoDate.nullable(), capacity: z.number().int().min(1).max(100000).nullable(),
  registrationOpen: z.boolean(), status: z.enum(["draft", "published", "cancelled"]),
}).partial().strict();

const uuid = z.string().uuid();
const bad = (m = "Requête invalide.") => new AuthError(400, m);
const notFound = () => new AuthError(404, "Événement introuvable.");

const select = (uid: string) => `SELECT e.id, e.title, e.description, e.location, e.starts_at AS "startsAt", e.ends_at AS "endsAt",
    e.capacity, e.registration_open AS "registrationOpen", e.status,
    (SELECT count(*)::int FROM event_registrations r WHERE r.event_id = e.id) AS "registeredCount",
    EXISTS (SELECT 1 FROM event_registrations r WHERE r.event_id = e.id AND r.user_id = '${uuid.parse(uid)}') AS registered
  FROM events e`;

/** Membres : événements publiés ou annulés à venir. content.write + all : tout, y compris brouillons et passés. */
export async function listEvents(actor: SessionInfo, opts: { all?: boolean } = {}) {
  const all = !!opts.all && actor.permissions.includes("content.write");
  const where = all ? "" : "WHERE e.status IN ('published','cancelled') AND COALESCE(e.ends_at, e.starts_at) >= now() - interval '1 day'";
  return withChurch(actor.churchId, async (tx) => (await tx.query(
    `${select(uuid.parse(actor.userId))} ${where} ORDER BY e.starts_at ASC LIMIT 300`)).rows);
}

export async function createEvent(actor: SessionInfo, raw: unknown) {
  requirePermission(actor, "content.write");
  const p = EventInput.safeParse(raw);
  if (!p.success) throw bad(p.error.issues[0]?.message);
  const d = p.data;
  return withChurch(actor.churchId, async (tx) => {
    const id = (await tx.query(
      `INSERT INTO events(church_id,title,description,location,starts_at,ends_at,capacity,registration_open,status,created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [actor.churchId, d.title, d.description, d.location, d.startsAt, d.endsAt, d.capacity, d.registrationOpen, d.status, actor.userId])).rows[0].id;
    await tx.query("INSERT INTO audit_logs(church_id,actor_user_id,action,entity,entity_id) VALUES ($1,$2,'event.create','event',$3)", [actor.churchId, actor.userId, id]);
    return (await tx.query(`${select(actor.userId)} WHERE e.id = $1`, [id])).rows[0];
  });
}

export async function updateEvent(actor: SessionInfo, id: string, raw: unknown) {
  requirePermission(actor, "content.write");
  if (!uuid.safeParse(id).success) throw notFound();
  const p = Patch.safeParse(raw);
  if (!p.success) throw bad(p.error.issues[0]?.message);
  const d = p.data;
  const has = (k: keyof typeof d) => k in d;
  return withChurch(actor.churchId, async (tx) => {
    const cur = (await tx.query("SELECT starts_at, ends_at, capacity FROM events WHERE id = $1 FOR UPDATE", [id])).rows[0];
    if (!cur) throw notFound();
    const starts = new Date(d.startsAt ?? cur.starts_at), ends = has("endsAt") ? (d.endsAt ? new Date(d.endsAt) : null) : cur.ends_at;
    if (ends && ends < starts) throw bad("La fin doit suivre le début.");
    if (d.capacity != null) {
      const n = (await tx.query("SELECT count(*)::int AS n FROM event_registrations WHERE event_id = $1", [id])).rows[0].n;
      if (d.capacity < n) throw bad(`Capacité inférieure au nombre d'inscrits (${n}).`);
    }
    await tx.query(
      `UPDATE events SET title = COALESCE($2,title), description = COALESCE($3,description), location = COALESCE($4,location),
         starts_at = COALESCE($5,starts_at), ends_at = CASE WHEN $6 THEN $7::timestamptz ELSE ends_at END,
         capacity = CASE WHEN $8 THEN $9::int ELSE capacity END, registration_open = COALESCE($10,registration_open),
         status = COALESCE($11,status), updated_at = now() WHERE id = $1`,
      [id, d.title ?? null, d.description ?? null, d.location ?? null, d.startsAt ?? null, has("endsAt"), d.endsAt ?? null,
       has("capacity"), d.capacity ?? null, d.registrationOpen ?? null, d.status ?? null]);
    await tx.query("INSERT INTO audit_logs(church_id,actor_user_id,action,entity,entity_id) VALUES ($1,$2,'event.update','event',$3)", [actor.churchId, actor.userId, id]);
    return (await tx.query(`${select(actor.userId)} WHERE e.id = $1`, [id])).rows[0];
  });
}

/** Inscription du membre connecté. Verrou sur l'événement : la capacité n'est jamais dépassée en concurrence. Idempotent. */
export async function register(actor: SessionInfo, id: string) {
  if (!uuid.safeParse(id).success) throw notFound();
  return withChurch(actor.churchId, async (tx) => {
    const e = (await tx.query("SELECT status, registration_open, capacity, COALESCE(ends_at, starts_at) AS last FROM events WHERE id = $1 FOR UPDATE", [id])).rows[0];
    if (!e || e.status !== "published") throw notFound();
    if (!e.registration_open) throw new AuthError(409, "Les inscriptions ne sont pas ouvertes.");
    if (new Date(e.last) < new Date()) throw new AuthError(409, "Cet événement est terminé.");
    const already = (await tx.query("SELECT 1 FROM event_registrations WHERE event_id = $1 AND user_id = $2", [id, actor.userId])).rowCount;
    if (!already) {
      const n = (await tx.query("SELECT count(*)::int AS n FROM event_registrations WHERE event_id = $1", [id])).rows[0].n;
      if (e.capacity != null && n >= e.capacity) throw new AuthError(409, "Cet événement est complet.");
      await tx.query("INSERT INTO event_registrations(church_id,event_id,user_id) VALUES ($1,$2,$3)", [actor.churchId, id, actor.userId]);
    }
    return (await tx.query(`${select(actor.userId)} WHERE e.id = $1`, [id])).rows[0];
  });
}

export async function unregister(actor: SessionInfo, id: string) {
  if (!uuid.safeParse(id).success) throw notFound();
  return withChurch(actor.churchId, async (tx) => {
    if (!(await tx.query("SELECT 1 FROM events WHERE id = $1 AND status IN ('published','cancelled')", [id])).rowCount) throw notFound();
    await tx.query("DELETE FROM event_registrations WHERE event_id = $1 AND user_id = $2", [id, actor.userId]);
    return (await tx.query(`${select(actor.userId)} WHERE e.id = $1`, [id])).rows[0];
  });
}

/** Liste des inscrits : données personnelles, réservée à content.write et tracée dans l'audit. */
export async function listRegistrations(actor: SessionInfo, id: string) {
  requirePermission(actor, "content.write");
  if (!uuid.safeParse(id).success) throw notFound();
  return withChurch(actor.churchId, async (tx) => {
    if (!(await tx.query("SELECT 1 FROM events WHERE id = $1", [id])).rowCount) throw notFound();
    await tx.query("INSERT INTO audit_logs(church_id,actor_user_id,action,entity,entity_id) VALUES ($1,$2,'event.registrations.read','event',$3)", [actor.churchId, actor.userId, id]);
    return (await tx.query(
      `SELECT u.display_name AS "displayName", u.email, r.created_at AS "registeredAt"
         FROM event_registrations r JOIN users u ON u.id = r.user_id WHERE r.event_id = $1 ORDER BY r.created_at`, [id])).rows;
  });
}
