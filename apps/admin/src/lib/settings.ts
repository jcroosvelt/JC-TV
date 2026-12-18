import { z } from "zod";
import { withChurch } from "./db";
import { AuthError, requirePermission, type SessionInfo } from "./auth";

export const MODULES = ["home", "live", "radio", "reading", "prayer", "events", "groups", "teachings", "songs",
  "social", "news", "bible", "requests", "member", "notifications", "shop", "donations", "pastoral"] as const;
export const LANGUAGES = ["fr", "ht", "en", "es"] as const;

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Couleur au format #RRGGBB");
const url = z.string().url().max(500).refine((u) => u.startsWith("https://"), "https obligatoire");

export const SettingsInput = z.object({
  name: z.string().min(1).max(120).optional(),
  shortName: z.string().max(40).optional(),
  theme: z.object({
    primary: hex, secondary: hex, accent: hex.optional(),
    mode: z.enum(["light", "dark", "system"]).default("system"),
    logoUrl: url.optional(),
  }).optional(),
  languages: z.array(z.enum(LANGUAGES)).min(1).max(LANGUAGES.length).optional(),
  enabledModules: z.array(z.enum(MODULES)).min(1).optional(),
  registrationOpen: z.boolean().optional(),
  contact: z.object({
    phone: z.string().max(40).optional(), email: z.string().email().max(254).optional(),
    address: z.string().max(300).optional(), website: url.optional(),
    youtube: url.optional(), facebook: url.optional(),
  }).strict().optional(),
}).strict();

/** Configuration publique lue par l'application au démarrage (aucune donnée privée). */
export async function publicConfig(churchId: string) {
  return withChurch(churchId, async (tx) => {
    const r = (await tx.query(
      `SELECT c.name, c.short_name, c.timezone, s.theme, s.languages, s.enabled_modules, s.contact, s.registration_open
         FROM churches c LEFT JOIN church_settings s ON s.church_id = c.id`)).rows[0];
    if (!r) throw new AuthError(404, "Église introuvable.");
    return { name: r.name, shortName: r.short_name, timezone: r.timezone, theme: r.theme ?? {},
      languages: r.languages ?? ["fr"], enabledModules: r.enabled_modules ?? ["home"], contact: r.contact ?? {}, registrationOpen: r.registration_open ?? true };
  });
}

export async function updateSettings(actor: SessionInfo, raw: unknown) {
  requirePermission(actor, "church.manage");
  const p = SettingsInput.safeParse(raw);
  if (!p.success) throw new AuthError(400, p.error.issues[0]?.message ?? "Requête invalide.");
  const d = p.data;
  await withChurch(actor.churchId, async (tx) => {
    if (d.name !== undefined || d.shortName !== undefined)
      await tx.query("UPDATE churches SET name = COALESCE($1, name), short_name = COALESCE($2, short_name), updated_at = now() WHERE id = $3",
        [d.name ?? null, d.shortName ?? null, actor.churchId]);
    await tx.query(
      `INSERT INTO church_settings(church_id, theme, languages, enabled_modules, contact)
         VALUES ($1, COALESCE($2::jsonb,'{}'), COALESCE($3,ARRAY['fr']), COALESCE($4,ARRAY['home']), COALESCE($5::jsonb,'{}'))
       ON CONFLICT (church_id) DO UPDATE SET
         theme = COALESCE($2::jsonb, church_settings.theme), languages = COALESCE($3, church_settings.languages),
         enabled_modules = COALESCE($4, church_settings.enabled_modules), contact = COALESCE($5::jsonb, church_settings.contact),
         registration_open = COALESCE($6, church_settings.registration_open), updated_at = now()`,
      [actor.churchId, d.theme ? JSON.stringify(d.theme) : null, d.languages ?? null, d.enabledModules ?? null, d.contact ? JSON.stringify(d.contact) : null, d.registrationOpen ?? null]);
    await tx.query("INSERT INTO audit_logs(church_id, actor_user_id, action, entity) VALUES ($1,$2,'settings.update','church_settings')", [actor.churchId, actor.userId]);
  });
  return publicConfig(actor.churchId);
}
