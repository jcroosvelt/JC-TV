# Décisions (ADR)

## ADR-001 — Une application par église (2026-12-17)
**Décision :** chaque église a sa propre application et sa propre fiche de boutique. Le code est commun (Flutter « flavors », configuration par église).
**Pourquoi :** demande du commanditaire ; simplifie l'isolation des données et l'identité visuelle.
**Conséquences :** les tables métier gardent un `church_id` (MASTER_PROMPT §2.1) pour permettre un hébergement mutualisé plus tard. Chaque église publiée = une fiche App Store/Google Play à gérer.

## ADR-002 — Textes bibliques (2026-12-17)
**Décision :** les traductions sont une source de données interchangeable avec champs `licence` et `source` obligatoires. Seules des traductions du domaine public ou autorisées sont intégrées.
**Pourquoi :** AELF, Bible de Jérusalem et TOB sont protégées ; des versions françaises catholiques du domaine public existent (ex. Crampon 1923, à vérifier). À confirmer au Lot 7.

## ADR-003 — Migrations SQL d'abord (2026-12-17)
**Décision :** migrations en SQL pur (le RLS n'est pas exprimable proprement par un ORM) avec un exécuteur maison à somme de contrôle. Un ORM/constructeur typé (Drizzle) sera ajouté au Lot 3 pour les requêtes de l'API, sans gérer les migrations.
**Pourquoi :** contrôle total du RLS et des contraintes ; pas de dépendance lourde.

## ADR-004 — Authentification maison minimale (2026-12-17)
**Décision :** e-mail + mot de passe (scrypt du module `crypto` de Node, N=2^15), sessions opaques en base (jeton aléatoire 256 bits, seul le hash SHA-256 est stocké), cookie HttpOnly/SameSite=Lax pour le web, jeton Bearer pour le mobile. Inscription **uniquement sur invitation**.
**Pourquoi :** pas de service externe payant ; scrypt est éprouvé et sans dépendance native. Argon2 était proposé : écart signalé, réversible (le format de hash est versionné dans la chaîne stockée).
**Conséquences :** pas encore de récupération de mot de passe ni d'envoi d'e-mail (lot Notifications) ; le jeton d'invitation est renvoyé en clair uniquement hors production.
