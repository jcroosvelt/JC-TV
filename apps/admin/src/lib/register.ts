import { withChurch } from "./db";
import { AuthError, createSession } from "./auth";
import { hashPassword, MIN_PASSWORD_LENGTH, verifyPassword } from "./password";

const MAX_SIGNUPS_PER_HOUR = 30;     // frein global contre la création massive de comptes (pas encore de limitation par IP)
const norm = (e: string) => e.trim().toLowerCase();

/**
 * Inscription libre d'un fidèle : rôle « member » uniquement, jamais d'élévation. Désactivable (registration_open).
 * Pas de vérification de l'e-mail tant que l'envoi d'e-mails n'existe pas : quelqu'un peut donc s'inscrire avec l'adresse d'un tiers
 * (un compte « membre » sans privilège ; le vrai propriétaire de l'adresse ne perd rien, car un compte existant n'est jamais écrasé).
 */
export async function registerMember(churchId: string, emailRaw: string, displayName: string, password: string, acceptTerms: boolean, client = "web") {
  if (!acceptTerms) throw new AuthError(400, "Vous devez accepter la politique de confidentialité et les conditions d'utilisation.");
  if (password.length < MIN_PASSWORD_LENGTH) throw new AuthError(400, `Mot de passe : ${MIN_PASSWORD_LENGTH} caractères minimum.`);
  const name = displayName.trim();
  if (!name) throw new AuthError(400, "Votre nom est requis.");
  const email = norm(emailRaw);
  const hash = await hashPassword(password);
  const generic = new AuthError(409, "Impossible de créer ce compte avec ces informations.");
  return withChurch(churchId, async (tx) => {
    const open = (await tx.query("SELECT registration_open FROM church_settings")).rows[0]?.registration_open;
    if (open === false) throw new AuthError(403, "Les inscriptions sont fermées. Demandez une invitation à votre église.");
    const recent = (await tx.query("SELECT count(*)::int AS n FROM audit_logs WHERE action = 'auth.register' AND created_at > now() - interval '1 hour'")).rows[0].n;
    if (recent >= MAX_SIGNUPS_PER_HOUR) throw new AuthError(429, "Trop d'inscriptions en ce moment. Réessayez plus tard.");
    const role = (await tx.query("SELECT id FROM roles WHERE code = 'member'")).rows[0];
    if (!role) throw new AuthError(409, "Église non configurée.");
    let user = (await tx.query("SELECT id, password_hash, archived_at FROM users WHERE email = $1", [email])).rows[0];
    if (user) {
      // Compte déjà connu (autre église) : on n'y touche jamais sans son mot de passe ; réponse identique à tout autre refus.
      if (user.archived_at || !(await verifyPassword(password, user.password_hash))) throw generic;
      if ((await tx.query("SELECT 1 FROM memberships WHERE user_id = $1", [user.id])).rowCount) throw generic;   // déjà membre de cette église (RLS)
    } else {
      user = (await tx.query("INSERT INTO users(email,display_name,password_hash) VALUES ($1,$2,$3) RETURNING id", [email, name.slice(0, 100), hash])).rows[0];
    }
    await tx.query("INSERT INTO memberships(church_id,user_id,role_id,status) VALUES ($1,$2,$3,'active')", [churchId, user.id, role.id]);
    await tx.query("INSERT INTO consent_records(church_id,user_id,purpose,granted) VALUES ($1,$2,'terms_acceptance',true)", [churchId, user.id]);
    await tx.query("INSERT INTO audit_logs(church_id,actor_user_id,action,entity,entity_id) VALUES ($1,$2,'auth.register','user',$3)", [churchId, user.id, user.id]);
    return createSession(tx, churchId, user.id, client);
  });
}
