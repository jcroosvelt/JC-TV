import { z } from "zod";
import { withChurch } from "./db";
import { AuthError, requirePermission, type SessionInfo } from "./auth";

const DateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((d) => !Number.isNaN(Date.parse(d + "T00:00:00Z")) && new Date(d + "T00:00:00Z").toISOString().startsWith(d), "Date invalide");

export const ReadingInput = z.object({
  reference: z.string().trim().min(1).max(200),
  translation: z.string().trim().min(1, "Traduction obligatoire").max(100),
  source: z.string().trim().min(1, "Source ou licence du texte obligatoire").max(300),
  body: z.string().trim().min(1).max(20000),
  meditation: z.string().max(10000).default(""),
  commentary: z.string().max(10000).default(""),
  commentaryAuthor: z.string().max(200).default(""),
  status: z.enum(["draft", "published"]).default("draft"),
}).strict().refine((r) => !r.commentary.trim() || r.commentaryAuthor.trim(), { message: "Auteur du commentaire obligatoire", path: ["commentaryAuthor"] });

export const PrayerInput = z.object({
  title: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(10000),
  status: z.enum(["draft", "published"]).default("draft"),
}).strict();

function parseDate(d: string) {
  const p = DateStr.safeParse(d);
  if (!p.success) throw new AuthError(400, "Date invalide (AAAA-MM-JJ).");
  return p.data;
}

const readingCols = `reading_date::text AS date, reference, translation, source, body, meditation, commentary, commentary_author AS "commentaryAuthor", sections, context, status`;
const prayerCols = `prayer_date::text AS date, title, body, status`;

/** Lecture + prière pour une date. Sans date : « aujourd'hui » selon le fuseau de l'église. Membres : publié seulement. */
export async function getDaily(actor: SessionInfo, date?: string) {
  const d = date ? parseDate(date) : null;
  return withChurch(actor.churchId, async (tx) => {
    const day = d ?? (await tx.query("SELECT (now() AT TIME ZONE c.timezone)::date::text AS d FROM churches c")).rows[0].d;
    const reading = (await tx.query(`SELECT ${readingCols} FROM daily_readings WHERE reading_date = $1 AND status = 'published'`, [day])).rows[0] ?? null;
    const prayer = (await tx.query(`SELECT ${prayerCols} FROM daily_prayers WHERE prayer_date = $1 AND status = 'published'`, [day])).rows[0] ?? null;
    return { date: day as string, reading, prayer };
  });
}

/** Vue éditeur : brouillons inclus, sur une période (max 62 jours). */
export async function listDaily(actor: SessionInfo, from: string, to: string) {
  requirePermission(actor, "content.write");
  const f = parseDate(from), t = parseDate(to);
  if (new Date(t).getTime() - new Date(f).getTime() > 62 * 86400_000 || t < f) throw new AuthError(400, "Période invalide (62 jours maximum).");
  return withChurch(actor.churchId, async (tx) => ({
    readings: (await tx.query(`SELECT ${readingCols} FROM daily_readings WHERE reading_date BETWEEN $1 AND $2 ORDER BY reading_date`, [f, t])).rows,
    prayers: (await tx.query(`SELECT ${prayerCols} FROM daily_prayers WHERE prayer_date BETWEEN $1 AND $2 ORDER BY prayer_date`, [f, t])).rows,
  }));
}

export async function upsertReading(actor: SessionInfo, date: string, raw: unknown) {
  requirePermission(actor, "content.write");
  const day = parseDate(date);
  const p = ReadingInput.safeParse(raw);
  if (!p.success) throw new AuthError(400, p.error.issues[0]?.message ?? "Requête invalide.");
  const d = p.data;
  return withChurch(actor.churchId, async (tx) => {
    const row = (await tx.query(
      `INSERT INTO daily_readings(church_id,reading_date,reference,translation,source,body,meditation,commentary,commentary_author,status,created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (church_id, reading_date) DO UPDATE SET reference=EXCLUDED.reference, translation=EXCLUDED.translation, source=EXCLUDED.source,
         body=EXCLUDED.body, sections=NULL, context=NULL, meditation=EXCLUDED.meditation, commentary=EXCLUDED.commentary, commentary_author=EXCLUDED.commentary_author,
         status=EXCLUDED.status, updated_at=now()
       RETURNING ${readingCols}`,
      [actor.churchId, day, d.reference, d.translation, d.source, d.body, d.meditation, d.commentary, d.commentaryAuthor, d.status, actor.userId])).rows[0];
    await tx.query("INSERT INTO audit_logs(church_id,actor_user_id,action,entity,entity_id) VALUES ($1,$2,'daily_reading.upsert','daily_reading',$3)", [actor.churchId, actor.userId, day]);
    return row;
  });
}

export async function upsertPrayer(actor: SessionInfo, date: string, raw: unknown) {
  requirePermission(actor, "content.write");
  const day = parseDate(date);
  const p = PrayerInput.safeParse(raw);
  if (!p.success) throw new AuthError(400, p.error.issues[0]?.message ?? "Requête invalide.");
  const d = p.data;
  return withChurch(actor.churchId, async (tx) => {
    const row = (await tx.query(
      `INSERT INTO daily_prayers(church_id,prayer_date,title,body,status,created_by) VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (church_id, prayer_date) DO UPDATE SET title=EXCLUDED.title, body=EXCLUDED.body, status=EXCLUDED.status, updated_at=now()
       RETURNING ${prayerCols}`, [actor.churchId, day, d.title, d.body, d.status, actor.userId])).rows[0];
    await tx.query("INSERT INTO audit_logs(church_id,actor_user_id,action,entity,entity_id) VALUES ($1,$2,'daily_prayer.upsert','daily_prayer',$3)", [actor.churchId, actor.userId, day]);
    return row;
  });
}
