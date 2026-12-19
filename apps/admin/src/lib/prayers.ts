import { z } from "zod";
import { withChurch, type Tx } from "./db";
import { AuthError, requirePermission, type SessionInfo } from "./auth";

const uuid = z.string().uuid();
const bad = (m = "Requête invalide.") => new AuthError(400, m);
const audit = (tx: Tx, a: SessionInfo, action: string, id: string | null) =>
  tx.query("INSERT INTO audit_logs(church_id,actor_user_id,action,entity,entity_id) VALUES ($1,$2,$3,'prayer_library',$4)", [a.churchId, a.userId, action, id]);

export const LibraryPrayerInput = z.object({
  title: z.string().trim().min(1, "Titre requis.").max(150),
  category: z.string().trim().min(1).max(60).default("Prières essentielles"),
  body: z.string().trim().min(1, "Texte requis.").max(20000),
  sortOrder: z.number().int().min(0).max(100000).default(0),
  status: z.enum(["draft", "published"]).default("published"),
}).strict();
const Patch = LibraryPrayerInput.partial().strict();
const cols = `id, title, category, body, sort_order AS "sortOrder", status, updated_at AS "updatedAt"`;

/** Les membres voient les prières publiées ; content.write voit aussi les brouillons. */
export async function listLibraryPrayers(a: SessionInfo, opts: { all?: boolean } = {}) {
  const all = !!opts.all && a.permissions.includes("content.write");
  return withChurch(a.churchId, async (tx) => (await tx.query(
    `SELECT ${cols} FROM prayer_library ${all ? "" : "WHERE status = 'published'"} ORDER BY min(sort_order) OVER (PARTITION BY category), category, sort_order, title LIMIT 500`)).rows);
}

export async function createLibraryPrayer(a: SessionInfo, raw: unknown) {
  requirePermission(a, "content.write");
  const p = LibraryPrayerInput.safeParse(raw);
  if (!p.success) throw bad(p.error.issues[0]?.message);
  const d = p.data;
  return withChurch(a.churchId, async (tx) => {
    const row = (await tx.query(
      `INSERT INTO prayer_library(church_id,title,category,body,sort_order,status,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING ${cols}`,
      [a.churchId, d.title, d.category, d.body, d.sortOrder, d.status, a.userId])).rows[0];
    await audit(tx, a, "prayer_library.create", row.id);
    return row;
  });
}

export async function updateLibraryPrayer(a: SessionInfo, id: string, raw: unknown) {
  requirePermission(a, "content.write");
  if (!uuid.safeParse(id).success) throw new AuthError(404, "Prière introuvable.");
  const p = Patch.safeParse(raw);
  if (!p.success || Object.keys(p.data).length === 0) throw bad(p.success ? "Rien à modifier." : p.error.issues[0]?.message);
  const d = p.data;
  return withChurch(a.churchId, async (tx) => {
    const row = (await tx.query(
      `UPDATE prayer_library SET title = COALESCE($2,title), category = COALESCE($3,category), body = COALESCE($4,body),
         sort_order = COALESCE($5,sort_order), status = COALESCE($6,status), updated_at = now() WHERE id = $1 RETURNING ${cols}`,
      [id, d.title ?? null, d.category ?? null, d.body ?? null, d.sortOrder ?? null, d.status ?? null])).rows[0];
    if (!row) throw new AuthError(404, "Prière introuvable.");
    await audit(tx, a, "prayer_library.update", id);
    return row;
  });
}

export async function deleteLibraryPrayer(a: SessionInfo, id: string) {
  requirePermission(a, "content.write");
  if (!uuid.safeParse(id).success) throw new AuthError(404, "Prière introuvable.");
  return withChurch(a.churchId, async (tx) => {
    const r = await tx.query("DELETE FROM prayer_library WHERE id = $1", [id]);
    if (!r.rowCount) throw new AuthError(404, "Prière introuvable.");
    await audit(tx, a, "prayer_library.delete", id);
    return { ok: true };
  });
}

/**
 * Import en masse depuis un texte : chaque prière commence par une ligne « # Titre » ;
 * une ligne « ## Catégorie » change la catégorie des prières suivantes. L'ordre du texte est conservé.
 */
export function parsePrayerImport(text: string, defaultCategory: string) {
  const out: { title: string; category: string; body: string; sortOrder: number }[] = [];
  let category = defaultCategory, cur: { title: string; lines: string[] } | null = null;
  const flush = () => {
    if (cur) {
      const body = cur.lines.join("\n").trim();
      if (body) out.push({ title: cur.title, category, body, sortOrder: out.length * 10 });
    }
    cur = null;
  };
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    const cat = /^##\s+(.+?)\s*$/.exec(line), title = /^#\s+(.+?)\s*$/.exec(line);
    if (cat) { flush(); category = (cat[1] ?? "").slice(0, 60); }
    else if (title) { flush(); cur = { title: (title[1] ?? "").slice(0, 150), lines: [] }; }
    else if (cur) cur.lines.push(line);
  }
  flush();
  return out;
}

export async function importLibraryPrayers(a: SessionInfo, raw: unknown) {
  requirePermission(a, "content.write");
  const p = z.object({ text: z.string().min(1).max(500_000), category: z.string().trim().min(1).max(60).default("Prières essentielles"), status: z.enum(["draft", "published"]).default("published") }).strict().safeParse(raw);
  if (!p.success) throw bad(p.error.issues[0]?.message);
  const items = parsePrayerImport(p.data.text, p.data.category);
  if (items.length === 0) throw bad("Aucune prière trouvée : commencez chaque prière par une ligne « # Titre ».");
  if (items.length > 300) throw bad("300 prières maximum par import.");
  return withChurch(a.churchId, async (tx) => {
    for (const it of items) {
      if (it.body.length > 20000) throw bad(`« ${it.title} » dépasse 20 000 caractères.`);
      await tx.query("INSERT INTO prayer_library(church_id,title,category,body,sort_order,status,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7)",
        [a.churchId, it.title, it.category, it.body, it.sortOrder, p.data.status, a.userId]);
    }
    await audit(tx, a, "prayer_library.import", null);
    return { imported: items.length };
  });
}
