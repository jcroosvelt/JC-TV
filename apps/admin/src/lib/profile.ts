import { z } from "zod";
import { withChurch, type Tx } from "./db";
import { AuthError, requirePermission, type SessionInfo } from "./auth";
import { hashPassword, verifyPassword, MIN_PASSWORD_LENGTH } from "./password";

const bad = (m = "Requête invalide.") => new AuthError(400, m);
const uuid = z.string().uuid();
const audit = (tx: Tx, a: SessionInfo, action: string, entity: string, id: string | null) =>
  tx.query("INSERT INTO audit_logs(church_id,actor_user_id,action,entity,entity_id) VALUES ($1,$2,$3,$4,$5)", [a.churchId, a.userId, action, entity, id]);

const ProfilePatch = z.object({ displayName: z.string().trim().min(1).max(120), locale: z.enum(["fr", "ht", "en", "es"]),
  pseudo: z.string().trim().min(2, "Pseudo : 2 caractères minimum.").max(30, "Pseudo : 30 caractères maximum.").regex(/^[\p{L}\p{N}][\p{L}\p{N} ._-]*$/u, "Pseudo : lettres, chiffres, espace, point, tiret.").or(z.literal("")) }).partial().strict();

export async function getProfile(a: SessionInfo) {
  return withChurch(a.churchId, async (tx) => (await tx.query(
    `SELECT id, email, display_name AS "displayName", locale, (SELECT pseudo FROM memberships WHERE user_id = $1 AND church_id = $2) AS pseudo, (SELECT avatar FROM memberships WHERE user_id = $1 AND church_id = $2) AS avatar FROM users WHERE id = $1`, [a.userId, a.churchId])).rows[0]);
}

export async function updateProfile(a: SessionInfo, raw: unknown) {
  const p = ProfilePatch.safeParse(raw);
  if (!p.success || Object.keys(p.data).length === 0) throw bad(p.success ? "Rien à modifier." : p.error.issues[0]?.message);
  return withChurch(a.churchId, async (tx) => {
    const r = (await tx.query(
      `UPDATE users SET display_name = COALESCE($2,display_name), locale = COALESCE($3,locale), updated_at = now() WHERE id = $1
       RETURNING id, email, display_name AS "displayName", locale`, [a.userId, p.data.displayName ?? null, p.data.locale ?? null])).rows[0];
    if (p.data.pseudo !== undefined) {
      try { await tx.query("UPDATE memberships SET pseudo = $3 WHERE user_id = $1 AND church_id = $2", [a.userId, a.churchId, p.data.pseudo || null]); }
      catch (e) { if ((e as { code?: string }).code === "23505") throw new AuthError(409, "Ce pseudo est déjà pris."); throw e; }
    }
    await audit(tx, a, "profile.update", "user", a.userId);
    return { ...r, pseudo: p.data.pseudo === undefined ? (await tx.query("SELECT pseudo FROM memberships WHERE user_id = $1 AND church_id = $2", [a.userId, a.churchId])).rows[0]?.pseudo ?? null : p.data.pseudo || null };
  });
}

const AVATAR_RE = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/;
const MAGIC: Record<string, (b: Buffer) => boolean> = {
  jpeg: (b) => b[0] === 0xff && b[1] === 0xd8,
  png: (b) => b.subarray(0, 4).toString("hex") === "89504e47",
  webp: (b) => b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP",
};

/** Photo de profil : data-URL d'une petite image (≤ 150 Ko), signature du fichier vérifiée. `null` la supprime. */
export async function setAvatar(a: SessionInfo, raw: unknown) {
  const p = z.object({ image: z.string().max(200_000).nullable() }).strict().safeParse(raw);
  if (!p.success) throw bad("Image trop lourde (150 Ko maximum).");
  let value: string | null = null;
  if (p.data.image !== null) {
    const m = AVATAR_RE.exec(p.data.image);
    const bytes = m ? Buffer.from(m[2]!, "base64") : null;
    if (!m || !bytes || bytes.length > 150_000 || !MAGIC[m[1]!]!(bytes)) throw bad("Image invalide : JPEG, PNG ou WebP, 150 Ko maximum.");
    value = p.data.image;
  }
  return withChurch(a.churchId, async (tx) => {
    await tx.query("UPDATE memberships SET avatar = $3 WHERE user_id = $1 AND church_id = $2", [a.userId, a.churchId, value]);
    await audit(tx, a, value ? "profile.avatar_set" : "profile.avatar_clear", "user", a.userId);
    return { avatar: value };
  });
}

/** Changement de mot de passe : exige l'ancien ; ferme toutes les AUTRES sessions. */
export async function changePassword(a: SessionInfo, raw: unknown) {
  const p = z.object({ current: z.string().min(1).max(200), next: z.string().max(200) }).strict().safeParse(raw);
  if (!p.success) throw bad();
  if (p.data.next.length < MIN_PASSWORD_LENGTH) throw bad(`Mot de passe : ${MIN_PASSWORD_LENGTH} caractères minimum.`);
  const hash = await hashPassword(p.data.next);
  return withChurch(a.churchId, async (tx) => {
    const cur = (await tx.query("SELECT password_hash FROM users WHERE id = $1", [a.userId])).rows[0];
    if (!(await verifyPassword(p.data.current, cur?.password_hash ?? null))) throw new AuthError(401, "Mot de passe actuel incorrect.");
    await tx.query("UPDATE users SET password_hash = $2, updated_at = now() WHERE id = $1", [a.userId, hash]);
    const n = await tx.query("UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND id <> $2 AND revoked_at IS NULL", [a.userId, a.sessionId]);
    await audit(tx, a, "auth.password_change", "user", a.userId);
    return { revokedSessions: n.rowCount ?? 0 };
  });
}

export async function listSessions(a: SessionInfo) {
  return withChurch(a.churchId, async (tx) => (await tx.query(
    `SELECT id, client, created_at AS "createdAt", last_seen_at AS "lastSeenAt", (id = $2) AS current
       FROM sessions WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now() ORDER BY last_seen_at DESC`, [a.userId, a.sessionId])).rows);
}

export async function revokeSession(a: SessionInfo, id: string) {
  if (!uuid.safeParse(id).success) throw new AuthError(404, "Session introuvable.");
  return withChurch(a.churchId, async (tx) => {
    const r = await tx.query("UPDATE sessions SET revoked_at = now() WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL", [id, a.userId]);
    if (!r.rowCount) throw new AuthError(404, "Session introuvable.");
    await audit(tx, a, "session.revoke", "session", id);
    return { ok: true };
  });
}

/** Export de MES données dans cette église (accès). Journalisé. */
export async function exportMyData(a: SessionInfo) {
  return withChurch(a.churchId, async (tx) => {
    const q = async (sql: string) => (await tx.query(sql, [a.userId])).rows;
    const data = {
      generatedAt: new Date().toISOString(),
      profile: (await q(`SELECT email, display_name AS "displayName", locale, created_at AS "createdAt" FROM users WHERE id = $1`))[0],
      role: a.role,
      eventRegistrations: await q(`SELECT e.title, e.starts_at AS "startsAt", r.created_at AS "registeredAt" FROM event_registrations r JOIN events e ON e.id = r.event_id WHERE r.user_id = $1 ORDER BY r.created_at`),
      prayerRequests: await q(`SELECT body, category, share_public AS "sharePublic", moderation, status, created_at AS "createdAt" FROM prayer_requests WHERE user_id = $1 ORDER BY created_at`),
      pastoralRequests: await q(`SELECT kind, subject, message, contact_preference AS "contactPreference", status, response, created_at AS "createdAt" FROM pastoral_requests WHERE user_id = $1 ORDER BY created_at`),
      orders: await q(`SELECT status, total_cents AS "totalCents", currency, fulfillment, contact_name AS "contactName", contact_phone AS "contactPhone", delivery_address AS "deliveryAddress", note, created_at AS "createdAt" FROM orders WHERE user_id = $1 ORDER BY created_at`),
      donations: await q(`SELECT amount_cents AS "amountCents", currency, fund, note, status, created_at AS "createdAt" FROM donations WHERE user_id = $1 ORDER BY created_at`),
      consents: await q(`SELECT purpose, granted, created_at AS "createdAt" FROM consent_records WHERE user_id = $1 ORDER BY created_at`),
    };
    await tx.query("INSERT INTO data_export_requests(church_id,user_id) VALUES ($1,$2)", [a.churchId, a.userId]);
    await audit(tx, a, "data.export", "user", a.userId);
    return data;
  });
}

/** Demande de suppression de compte (traitée par la gestion des membres). Une seule demande en attente. */
export async function requestDeletion(a: SessionInfo, raw: unknown) {
  const p = z.object({ reason: z.string().max(500).default("") }).strict().safeParse(raw ?? {});
  if (!p.success) throw bad();
  return withChurch(a.churchId, async (tx) => {
    try {
      const r = (await tx.query("INSERT INTO deletion_requests(church_id,user_id,reason) VALUES ($1,$2,$3) RETURNING id, status, created_at AS \"createdAt\"", [a.churchId, a.userId, p.data.reason])).rows[0];
      await audit(tx, a, "deletion.request", "user", a.userId);
      return r;
    } catch (e) {
      if ((e as { code?: string }).code === "23505") throw new AuthError(409, "Une demande de suppression est déjà en cours.");
      throw e;
    }
  });
}

export async function myDeletionRequest(a: SessionInfo) {
  return withChurch(a.churchId, async (tx) => (await tx.query(
    "SELECT id, status, created_at AS \"createdAt\" FROM deletion_requests WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1", [a.userId])).rows[0] ?? null);
}

export async function listDeletionRequests(a: SessionInfo) {
  requirePermission(a, "members.manage");
  return withChurch(a.churchId, async (tx) => (await tx.query(
    `SELECT d.id, d.status, d.reason, d.created_at AS "createdAt", u.display_name AS "displayName", u.email
       FROM deletion_requests d JOIN users u ON u.id = d.user_id WHERE d.status = 'pending' ORDER BY d.created_at`)).rows);
}

/** Exécute une suppression : efface les données de la personne dans cette église, retire son appartenance,
 *  anonymise son identité si elle n'appartient plus à aucune église. Le journal d'audit est conservé (sans contenu privé). */
export async function processDeletion(a: SessionInfo, id: string, decision: "process" | "reject") {
  requirePermission(a, "members.manage");
  if (!uuid.safeParse(id).success) throw new AuthError(404, "Demande introuvable.");
  return withChurch(a.churchId, async (tx) => {
    const d = (await tx.query("SELECT user_id FROM deletion_requests WHERE id = $1 AND status = 'pending' FOR UPDATE", [id])).rows[0];
    if (!d) throw new AuthError(404, "Demande introuvable.");
    if (decision === "reject") {
      await tx.query("UPDATE deletion_requests SET status = 'rejected', processed_at = now(), processed_by = $2 WHERE id = $1", [id, a.userId]);
      await audit(tx, a, "deletion.reject", "deletion_request", id);
      return { status: "rejected" as const };
    }
    if (d.user_id === a.userId) throw new AuthError(409, "Un administrateur ne peut pas traiter sa propre suppression.");
    const uid = d.user_id as string;
    for (const t of ["event_registrations", "prayer_requests", "pastoral_requests", "consent_records", "data_export_requests",
                     "notification_campaigns", "notification_devices", "notification_preferences", "live_chat_messages", "chat_sanctions", "prayer_comments", "prayer_support"])
      await tx.query(`DELETE FROM ${t} WHERE user_id = $1`, [uid]);
    // Boutique et dons : conservés pour la comptabilité, mais détachés de la personne.
    await tx.query("UPDATE orders SET user_id = NULL, contact_name = '', contact_phone = '', delivery_address = '', note = '' WHERE user_id = $1", [uid]);
    await tx.query("UPDATE donations SET user_id = NULL, note = '' WHERE user_id = $1", [uid]);
    await tx.query("DELETE FROM chat_user_blocks WHERE blocker_id = $1 OR blocked_id = $1", [uid]);
    await tx.query("UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL", [uid]);
    await tx.query("UPDATE invitations SET email = 'supprime@invalid.local' WHERE accepted_at IS NOT NULL AND lower(email) = (SELECT lower(email) FROM users WHERE id = $1)", [uid]);
    await tx.query("DELETE FROM memberships WHERE user_id = $1", [uid]);
    const anonymized = (await tx.query("SELECT anonymize_orphan_user($1) AS ok", [uid])).rows[0].ok as boolean;
    await tx.query("UPDATE deletion_requests SET status = 'processed', processed_at = now(), processed_by = $2 WHERE id = $1", [id, a.userId]);
    await audit(tx, a, "deletion.process", "deletion_request", id);
    return { status: "processed" as const, anonymized };
  });
}
