# Déploiement

Non configuré à ce stade. Plan : branches Neon par environnement, Vercel Preview/Production, production après validation explicite (MASTER_PROMPT §10).
Actions humaines requises plus tard : comptes Neon, Vercel, Firebase, Apple Developer, Google Play.

## Distribution (ADR-005)
- Web/API : une instance Vercel + une base Neon par église, adresse propre.
- Android : APK signé, hébergé sur le site de l'église ; l'app vérifie une version minimale côté serveur.

## Base de données de production (Neon)
- Projet Neon `jc-tv` (région aws-us-east-1, Postgres 17, base `jctv`) créé le 2026-12-17. Migrations 0001 à 0004 appliquées et enregistrées dans `schema_migrations` (mêmes empreintes que l'exécuteur). Catalogue de permissions inséré. **Aucune église, aucun utilisateur, aucune donnée de démonstration.**
- Création de la vraie église : `DATABASE_URL=… CHURCH_SLUG=… CHURCH_NAME="…" pnpm --filter @jc-tv/database create-church`, puis le premier administrateur : `CHURCH_SLUG=… ADMIN_EMAIL=… ADMIN_PASSWORD=… DATABASE_URL=… pnpm --filter @jc-tv/admin create-admin`.
- Variables Vercel (Settings → Environment Variables), à saisir par le propriétaire du compte : `DATABASE_URL` (chaîne Neon, jamais dans le dépôt) et `CHURCH_SLUG`. Racine du projet Vercel : `apps/admin`.
- Les chaînes de connexion Neon ne sont pas exposées ici : à copier depuis la console Neon (Connect).
