import { z } from "zod";
import { withChurch, type Tx } from "./db";
import { AuthError, requirePermission, type SessionInfo } from "./auth";
import { getPushProvider } from "./push";
import { canonicalSubscription } from "./web-push";

const bad = (m = "Requête invalide.") => new AuthError(400, m);
const uuid = z.string().uuid();
export const CATEGORIES = ["announcements", "live", "events", "daily"] as const;
const Category = z.enum(CATEGORIES);
const audit = (tx: Tx, churchId: string, actor: string | null, action: string, id: string | null) =>
  tx.query("INSERT INTO audit_logs(church_id,actor_user_id,action,entity,entity_id) VALUES ($1,$2,$3,'notification',$4)", [churchId, actor, action, id]);

/* ---------- Appareils ---------- */
const DeviceInput = z.object({
  platform: z.enum(["android", "ios", "web"]), token: z.string().trim().min(20).max(4096),
  locale: z.string().regex(/^[a-z]{2,3}$/).default("fr"), appVersion: z.string().max(40).optional(),
}).strict();

/** Enregistre (ou transfère) un jeton : un appareil partagé appartient toujours au dernier membre connecté. */
export async function registerDevice(a: SessionInfo, raw: unknown) {
  const p = DeviceInput.safeParse(raw);
  if (!p.success) throw bad("Appareil invalide.");
  const d = { ...p.data };
  if (d.platform === "web") {   // abonnement Web Push : adresse limitée aux services des navigateurs, forme canonique (voir web-push.ts)
    const c = canonicalSubscription(d.token);
    if (!c) throw bad("Abonnement invalide.");
    d.token = c;
  } else if (d.token.startsWith("{")) throw bad("Appareil invalide.");
  return withChurch(a.churchId, async (tx) => (await tx.query(
    `INSERT INTO notification_devices(church_id,user_id,platform,token,locale,app_version) VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (church_id, token) DO UPDATE SET user_id = EXCLUDED.user_id, platform = EXCLUDED.platform, locale = EXCLUDED.locale,
       app_version = EXCLUDED.app_version, last_seen_at = now(), invalidated_at = NULL
     RETURNING id, platform, locale, last_seen_at AS "lastSeenAt"`, [a.churchId, a.userId, d.platform, d.token, d.locale, d.appVersion ?? null])).rows[0]);
}

export async function myDevices(a: SessionInfo) {
  return withChurch(a.churchId, async (tx) => (await tx.query(
    `SELECT id, platform, locale, app_version AS "appVersion", last_seen_at AS "lastSeenAt" FROM notification_devices
      WHERE user_id = $1 AND invalidated_at IS NULL ORDER BY last_seen_at DESC`, [a.userId])).rows);
}

export async function removeDevice(a: SessionInfo, id: string) {
  if (!uuid.safeParse(id).success) throw new AuthError(404, "Appareil introuvable.");
  const n = await withChurch(a.churchId, async (tx) => (await tx.query("DELETE FROM notification_devices WHERE id = $1 AND user_id = $2", [id, a.userId])).rowCount);
  if (!n) throw new AuthError(404, "Appareil introuvable.");
  return { ok: true };
}

/* ---------- Préférences ---------- */
export async function getPreferences(a: SessionInfo) {
  const rows = await withChurch(a.churchId, async (tx) => (await tx.query("SELECT category, enabled FROM notification_preferences WHERE user_id = $1", [a.userId])).rows);
  const map = new Map(rows.map((r) => [r.category as string, r.enabled as boolean]));
  return Object.fromEntries(CATEGORIES.map((c) => [c, map.get(c) ?? true])) as Record<(typeof CATEGORIES)[number], boolean>;
}

const PrefsInput = z.object(Object.fromEntries(CATEGORIES.map((c) => [c, z.boolean().optional()]))).strict();
export async function setPreferences(a: SessionInfo, raw: unknown) {
  const p = PrefsInput.safeParse(raw);
  if (!p.success) throw bad("Préférences invalides.");
  await withChurch(a.churchId, async (tx) => {
    for (const [category, enabled] of Object.entries(p.data))
      if (typeof enabled === "boolean")
        await tx.query(
          `INSERT INTO notification_preferences(church_id,user_id,category,enabled) VALUES ($1,$2,$3,$4)
           ON CONFLICT (church_id,user_id,category) DO UPDATE SET enabled = EXCLUDED.enabled, updated_at = now()`, [a.churchId, a.userId, category, enabled]);
  });
  return getPreferences(a);
}

/* ---------- Campagnes (personnel) ---------- */
export const CampaignInput = z.object({
  category: Category, title: z.string().trim().min(1).max(80), body: z.string().trim().min(1).max(240),
  audience: z.enum(["all", "event", "language"]).default("all"),
  eventId: z.string().uuid().optional(), language: z.string().regex(/^[a-z]{2,3}$/).optional(),
  scheduledAt: z.string().datetime({ offset: true }).nullable().default(null),
  sendNow: z.boolean().default(false),
}).strict();

const campCols = `id, category, title, body, audience, event_id AS "eventId", language, status, scheduled_at AS "scheduledAt", sent_at AS "sentAt",
  recipients, delivered, failed, invalid_tokens AS "invalidTokens", created_at AS "createdAt"`;

export async function createCampaign(a: SessionInfo, raw: unknown) {
  requirePermission(a, "content.write");
  const p = CampaignInput.safeParse(raw);
  if (!p.success) throw bad(p.error.issues[0]?.message);
  const d = p.data;
  if (d.audience === "event" && !d.eventId) throw bad("Événement requis pour ce public.");
  if (d.audience === "language" && !d.language) throw bad("Langue requise pour ce public.");
  if (d.audience === "all" && (d.eventId || d.language)) throw bad("Public incohérent.");
  if (d.sendNow && d.scheduledAt) throw bad("Choisissez : envoi immédiat ou programmé.");
  if (d.scheduledAt && new Date(d.scheduledAt).getTime() < Date.now() - 60_000) throw bad("La date programmée est passée.");
  const row = await withChurch(a.churchId, async (tx) => {
    if (d.eventId && !(await tx.query("SELECT 1 FROM events WHERE id = $1", [d.eventId])).rowCount) throw new AuthError(404, "Événement introuvable.");
    const r = (await tx.query(
      `INSERT INTO notification_campaigns(church_id,category,title,body,audience,event_id,language,status,scheduled_at,created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING ${campCols}`,
      [a.churchId, d.category, d.title, d.body, d.audience, d.eventId ?? null, d.language ?? null, d.scheduledAt ? "scheduled" : "draft", d.scheduledAt, a.userId])).rows[0];
    await audit(tx, a.churchId, a.userId, "notification.create", r.id);
    return r;
  });
  return d.sendNow ? sendCampaign(a, row.id) : row;
}

export async function listCampaigns(a: SessionInfo) {
  requirePermission(a, "content.write");
  return withChurch(a.churchId, async (tx) => (await tx.query(`SELECT ${campCols} FROM notification_campaigns WHERE audience <> 'user' ORDER BY created_at DESC LIMIT 100`)).rows);
}

export async function cancelCampaign(a: SessionInfo, id: string) {
  requirePermission(a, "content.write");
  if (!uuid.safeParse(id).success) throw new AuthError(404, "Campagne introuvable.");
  return withChurch(a.churchId, async (tx) => {
    const r = (await tx.query(`UPDATE notification_campaigns SET status = 'cancelled' WHERE id = $1 AND status IN ('draft','scheduled') RETURNING ${campCols}`, [id])).rows[0];
    if (!r) throw new AuthError(409, "Seules les campagnes en brouillon ou programmées peuvent être annulées.");
    await audit(tx, a.churchId, a.userId, "notification.cancel", id);
    return r;
  });
}

export async function sendCampaign(a: SessionInfo, id: string) {
  requirePermission(a, "content.write");
  if (!uuid.safeParse(id).success) throw new AuthError(404, "Campagne introuvable.");
  const r = await dispatchCampaign(a.churchId, id, a.userId);
  if (!r) throw new AuthError(409, "Cette campagne a déjà été envoyée ou annulée.");
  return r;
}

const PUSH_BATCH = 500;

/**
 * Envoi d'une campagne. La boîte de réception de l'app est TOUJOURS alimentée ; le push n'est tenté que si un fournisseur est configuré
 * (sinon on le dit : pushStatus = "no_provider", rien n'est simulé). Idempotent : la campagne est « réservée » par un UPDATE conditionnel.
 */
export async function dispatchCampaign(churchId: string, id: string, actor: string | null) {
  const provider = await getPushProvider(churchId);
  const camp = await withChurch(churchId, async (tx) => {
    const c = (await tx.query("UPDATE notification_campaigns SET status = 'sending' WHERE id = $1 AND status IN ('draft','scheduled') RETURNING id, category, title, body", [id])).rows[0];
    if (!c) return null;
    if (provider) {
      await tx.query(
        `INSERT INTO notification_deliveries(church_id,campaign_id,device_id)
         SELECT $1, c.id, d.id FROM notification_campaigns c
           JOIN notification_devices d ON d.church_id = c.church_id AND d.invalidated_at IS NULL
           JOIN memberships m ON m.church_id = d.church_id AND m.user_id = d.user_id AND m.status = 'active'
          WHERE c.id = $2
            AND NOT EXISTS (SELECT 1 FROM notification_preferences p WHERE p.user_id = d.user_id AND p.category = c.category AND NOT p.enabled)
            AND (c.audience = 'all'
                 OR (c.audience = 'user' AND d.user_id = c.user_id)
                 OR (c.audience = 'language' AND d.locale = c.language)
                 OR (c.audience = 'event' AND EXISTS (SELECT 1 FROM event_registrations r WHERE r.event_id = c.event_id AND r.user_id = d.user_id)))
         ON CONFLICT DO NOTHING`, [churchId, id]);
    }
    return c as { id: string; category: string; title: string; body: string };
  });
  if (!camp) return null;

  let delivered = 0, failed = 0, invalid = 0, total = 0;
  if (provider) {
    for (;;) {
      const batch = await withChurch(churchId, async (tx) => (await tx.query(
        `SELECT dl.id, d.id AS device_id, d.token FROM notification_deliveries dl JOIN notification_devices d ON d.id = dl.device_id
          WHERE dl.campaign_id = $1 AND dl.status = 'pending' LIMIT ${PUSH_BATCH}`, [id])).rows);
      if (!batch.length) break;
      total += batch.length;
      // Charge utile : jamais de contenu confidentiel — uniquement le texte public de la campagne et sa catégorie.
      const msg = { title: camp.title, body: camp.body, data: { category: camp.category, campaignId: id } };
      const results = await Promise.all(batch.map((b) => provider.send(b.token as string, msg)));
      await withChurch(churchId, async (tx) => {
        for (let i = 0; i < batch.length; i++) {
          const res = results[i]!;
          const st = res.ok ? "sent" : res.invalidToken ? "invalid_token" : "failed";
          await tx.query("UPDATE notification_deliveries SET status = $2, error = $3 WHERE id = $1", [batch[i]!.id, st, res.ok ? null : res.error]);
          if (res.ok) delivered++; else if (res.invalidToken) { invalid++; await tx.query("UPDATE notification_devices SET invalidated_at = now() WHERE id = $1", [batch[i]!.device_id]); } else failed++;
        }
      });
    }
  }
  const final = await withChurch(churchId, async (tx) => {
    const r = (await tx.query(
      `UPDATE notification_campaigns SET status = 'sent', sent_at = now(), recipients = $2, delivered = $3, failed = $4, invalid_tokens = $5
        WHERE id = $1 RETURNING ${campCols}`, [id, total, delivered, failed, invalid])).rows[0];
    await audit(tx, churchId, actor, "notification.send", id);
    return r;
  });
  return { ...final, pushStatus: provider ? provider.name : "no_provider" };
}

/** Tâche planifiée : envoie les campagnes programmées dont l'heure est venue. */
export async function runDueCampaigns(churchId: string) {
  const ids = await withChurch(churchId, async (tx) => (await tx.query(
    "SELECT id FROM notification_campaigns WHERE status = 'scheduled' AND scheduled_at <= now() ORDER BY scheduled_at LIMIT 20")).rows.map((r) => r.id as string));
  let sent = 0;
  for (const id of ids) if (await dispatchCampaign(churchId, id, null)) sent++;
  return { sent };
}

/* ---------- Boîte de réception du membre (alimentée même sans push) ---------- */
export async function myInbox(a: SessionInfo) {
  return withChurch(a.churchId, async (tx) => (await tx.query(
    `SELECT c.id, c.category, c.title, c.body, c.sent_at AS "sentAt" FROM notification_campaigns c
      WHERE c.status = 'sent' AND c.sent_at > now() - interval '60 days'
        AND NOT EXISTS (SELECT 1 FROM notification_preferences p WHERE p.user_id = $1 AND p.category = c.category AND NOT p.enabled)
        AND (c.audience = 'all'
             OR (c.audience = 'user' AND c.user_id = $1)
             OR (c.audience = 'event' AND EXISTS (SELECT 1 FROM event_registrations r WHERE r.event_id = c.event_id AND r.user_id = $1))
             OR (c.audience = 'language' AND EXISTS (SELECT 1 FROM notification_devices d WHERE d.user_id = $1 AND d.locale = c.language AND d.invalidated_at IS NULL)))
      ORDER BY c.sent_at DESC LIMIT 50`, [a.userId])).rows);
}

/** Rétention : journal d'envoi 90 jours. */
export async function purgeDeliveries(churchId: string) {
  return withChurch(churchId, async (tx) => (await tx.query("DELETE FROM notification_deliveries WHERE created_at < now() - interval '90 days'")).rowCount ?? 0);
}
