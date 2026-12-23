import { createHash } from "node:crypto";
import { after } from "next/server";
import { z } from "zod";
import { withChurch, type Tx } from "./db";
import { AuthError, requirePermission, type SessionInfo } from "./auth";
import { dispatchCampaign } from "./notifications";

/** Envois automatiques, activés par défaut ; l'église peut couper chacun d'eux dans le tableau de bord. */
export const AUTO_KINDS = ["radio", "liveVideo", "eventReminder", "orders", "requests"] as const;
export type AutoKind = (typeof AUTO_KINDS)[number];

async function readAuto(tx: Tx): Promise<Record<AutoKind, boolean>> {
  const saved = ((await tx.query("SELECT auto_notifications AS a FROM church_settings")).rows[0]?.a ?? {}) as Partial<Record<AutoKind, boolean>>;
  return Object.fromEntries(AUTO_KINDS.map((k) => [k, saved[k] !== false])) as Record<AutoKind, boolean>;
}

export async function getAutoNotifications(a: SessionInfo) {
  requirePermission(a, "content.write");
  return withChurch(a.churchId, readAuto);
}

const Input = z.object(Object.fromEntries(AUTO_KINDS.map((k) => [k, z.boolean().optional()]))).strict();
export async function setAutoNotifications(a: SessionInfo, raw: unknown) {
  requirePermission(a, "content.write");
  const p = Input.safeParse(raw);
  if (!p.success) throw new AuthError(400, "Réglage invalide.");
  return withChurch(a.churchId, async (tx) => {
    await tx.query(
      `INSERT INTO church_settings(church_id, auto_notifications) VALUES ($1, $2::jsonb)
       ON CONFLICT (church_id) DO UPDATE SET auto_notifications = church_settings.auto_notifications || $2::jsonb, updated_at = now()`,
      [a.churchId, JSON.stringify(p.data)]);
    await tx.query("INSERT INTO audit_logs(church_id,actor_user_id,action,entity) VALUES ($1,$2,'notification.auto','church_settings')", [a.churchId, a.userId]);
    return readAuto(tx);
  });
}

type Message = {
  title: string; body: string; key: string;
  category: "live" | "events" | "personal"; audience?: "all" | "event" | "user"; eventId?: string; userId?: string;
  /** Pas d'autre envoi dont la clé commence pareil pendant ce nombre d'heures. */
  quiet?: { prefix: string; hours: number };
};

/** Crée et envoie une notification, une seule fois par clé. Ne lève jamais : l'action qui la déclenche ne doit pas échouer à cause d'elle. */
export async function emit(churchId: string, kind: AutoKind, m: Message): Promise<boolean> {
  try {
    const id = await withChurch(churchId, async (tx) => {
      if (!(await readAuto(tx))[kind]) return null;
      if (m.quiet && (await tx.query("SELECT 1 FROM notification_campaigns WHERE dedupe_key LIKE $1 AND created_at > now() - make_interval(hours => $2)", [`${m.quiet.prefix}%`, m.quiet.hours])).rowCount) return null;
      return (await tx.query(
        `INSERT INTO notification_campaigns(church_id,category,title,body,audience,event_id,user_id,status,scheduled_at,dedupe_key,automatic)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'scheduled',now(),$8,true)
         ON CONFLICT (church_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING RETURNING id`,
        [churchId, m.category, m.title.slice(0, 80), m.body.trim().slice(0, 240) || m.title.slice(0, 80), m.audience ?? "all", m.eventId ?? null, m.userId ?? null, m.key])).rows[0]?.id ?? null;
    });
    if (!id) return false;
    await dispatchCampaign(churchId, id as string, null);
    return true;
  } catch (e) {
    console.error("notification automatique :", e instanceof Error ? e.message : e);
    return false;
  }
}

/** Envoie après la réponse au navigateur quand c'est possible (Vercel), sinon tout de suite. */
async function later(fn: () => Promise<unknown>) {
  try { after(fn); } catch { await fn(); }
}

export const radioStarted = (churchId: string, sessionId: string, title: string) =>
  later(() => emit(churchId, "radio", { category: "live", title: "La radio est à l'antenne", body: title, key: `radio:${sessionId}`, quiet: { prefix: "radio:", hours: 2 } }));

export const liveStarted = (churchId: string, media: { id: string; kind: string; liveStatus: string | null; status: string; title: string }) =>
  media.kind !== "live" || media.liveStatus !== "live" || media.status !== "published" ? Promise.resolve()
    : later(() => emit(churchId, "liveVideo", { category: "live", title: "Le direct a commencé", body: media.title, key: `live:${media.id}:${new Date().toISOString().slice(0, 10)}` }));

const ORDER_TEXT = {
  paid: ["Paiement confirmé", "Le paiement de votre commande est confirmé."],
  rejected: ["Paiement non validé", "Le paiement de votre commande n'a pas été validé. Voir « Mes commandes »."],
  ready: ["Votre commande est prête", "Vous pouvez venir la chercher ou attendre sa livraison."],
  cancelled: ["Commande annulée", "Votre commande a été annulée. Voir « Mes commandes »."],
} as const;

/** Prévient uniquement la personne qui a passé la commande. */
export const orderChanged = (churchId: string, orderId: string, what: keyof typeof ORDER_TEXT) =>
  later(async () => {
    const userId = await withChurch(churchId, async (tx) => (await tx.query("SELECT user_id FROM orders WHERE id = $1", [orderId])).rows[0]?.user_id as string | null)
      .catch(() => null);
    if (!userId) return;
    const [title, body] = ORDER_TEXT[what];
    // Un paiement refusé puis redéclaré peut être refusé de nouveau : une clé par jour et par état suffit à éviter les doublons.
    await emit(churchId, "orders", { category: "personal", audience: "user", userId, title, body, key: `order:${orderId}:${what}:${new Date().toISOString().slice(0, 13)}` });
  });

/** Le contenu de la réponse n'apparaît jamais dans la notification (écran verrouillé). */
export const pastoralAnswered = (churchId: string, requestId: string, userId: string, state: string) =>
  later(() => emit(churchId, "requests", {
    category: "personal", audience: "user", userId, title: "Votre demande a été mise à jour", body: "Ouvrez « Mes demandes » pour lire la réponse.",
    key: `pastoral:${requestId}:${createHash("sha256").update(state).digest("hex").slice(0, 16)}`,
  }));

/** Tâche planifiée : rappel la veille des événements publiés (jour du fuseau de l'église). Inscrits s'il y en a, sinon tout le monde. */
export async function remindTomorrowEvents(churchId: string) {
  const events = await withChurch(churchId, async (tx) => (await tx.query(
    `SELECT e.id, e.title, e.location, to_char(e.starts_at AT TIME ZONE c.timezone, 'HH24:MI') AS time,
            to_char(e.starts_at AT TIME ZONE c.timezone, 'YYYY-MM-DD') AS day,
            EXISTS (SELECT 1 FROM event_registrations r WHERE r.event_id = e.id) AS registered
       FROM events e JOIN churches c ON c.id = e.church_id
      WHERE e.status = 'published' AND (e.starts_at AT TIME ZONE c.timezone)::date = (now() AT TIME ZONE c.timezone)::date + 1
      ORDER BY e.starts_at LIMIT 10`)).rows);
  let sent = 0;
  for (const e of events)
    if (await emit(churchId, "eventReminder", {
      category: "events", audience: e.registered ? "event" : "all", eventId: e.registered ? e.id : undefined,
      title: `Demain : ${e.title}`, body: `À ${String(e.time).replace(":", " h ")}${e.location ? ` — ${e.location}` : ""}`, key: `reminder:${e.id}:${e.day}`,
    })) sent++;
  return { sent };
}
