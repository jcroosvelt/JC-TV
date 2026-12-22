# Déploiement

Non configuré à ce stade. Plan : branches Neon par environnement, Vercel Preview/Production, production après validation explicite (MASTER_PROMPT §10).
Actions humaines requises plus tard : comptes Neon, Vercel, Firebase, Apple Developer, Google Play.

## Distribution (ADR-005)
- Web/API : une instance Vercel + une base Neon par église, adresse propre.
- Android : APK signé, hébergé sur le site de l'église ; l'app vérifie une version minimale côté serveur.

## Base de données de production (Neon)
- Projet Neon `jc-tv` (région aws-us-east-1, Postgres 17, base `jctv`) créé le 2026-12-17. Migrations 0001 à 0004 appliquées et enregistrées dans `schema_migrations` (mêmes empreintes que l'exécuteur). Catalogue de permissions inséré. **Aucune église, aucun utilisateur, aucune donnée de démonstration.**
- Création de la vraie église : `DATABASE_URL=… CHURCH_SLUG=… CHURCH_NAME="…" pnpm --filter @jc-tv/database create-church`, puis le premier administrateur : `CHURCH_SLUG=… ADMIN_EMAIL=… ADMIN_PASSWORD=… DATABASE_URL=… pnpm --filter @jc-tv/admin create-admin`.
- Variables Vercel (Settings → Environment Variables), à saisir par le propriétaire du compte : `DATABASE_URL` (chaîne Neon pooled, base `jctv`, jamais dans le dépôt), `CHURCH_SLUG=saint-jude-meyotte` et `CRON_SECRET` (`openssl rand -hex 32`). Adresse actuelle : https://jc-tv.vercel.app. Racine du projet Vercel : `apps/admin`.
- Les chaînes de connexion Neon ne sont pas exposées ici : à copier depuis la console Neon (Connect).

## Tâches planifiées et push (Lot 11)
Variables d'environnement Vercel du projet de l'église (en plus de `DATABASE_URL` et `CHURCH_SLUG`) :
- `CRON_SECRET` : chaîne aléatoire d'au moins 16 caractères. Vercel l'envoie automatiquement en `Authorization: Bearer` à la route `/api/jobs/run` programmée dans `apps/admin/vercel.json` (une fois par jour à 04:17 UTC).
- `FCM_SERVICE_ACCOUNT_JSON` (facultatif) : contenu JSON du compte de service Firebase de l'église. Sans lui, les notifications restent visibles dans l'app mais ne sont pas poussées sur les téléphones.
Migration à appliquer : `0008_notifications_chat.sql` (le runner `pnpm --filter @jc-tv/database migrate` s'en charge).

## Notifications de l'application web (Web Push)
Variables Vercel de l'église (en plus des précédentes), à saisir par le propriétaire : `VAPID_PUBLIC_KEY` et `VAPID_PRIVATE_KEY` (générées par `node scripts/vapid-keys.mjs` ; la clé privée ne va **que** dans Vercel), et facultativement `VAPID_SUBJECT` (`mailto:contact@…`) ; sans lui, l'adresse de production fournie par Vercel est utilisée. Aucune migration pour cette partie. Sans ces variables, les notifications web sont simplement absentes. Migration à appliquer pour la radio en boucle et la fin des directs YouTube : `0024_radio_loop_youtube_end.sql`.

## Protection contre les abus (limitation de débit)
L'application limite déjà les tentatives **par instance** (mémoire du serveur) : connexion, inscription, mot de passe oublié, envoi de segments audio, écoute du direct (voir `lib/rate-limit.ts`, `throttleIp`). Sur Vercel, plusieurs instances peuvent tourner en parallèle : cette limite est donc une première barrière, pas une garantie globale.

**À faire par le propriétaire (non fait, non vérifié) :** dans le tableau de bord Vercel → projet → *Firewall*, ajouter une règle de limitation de débit sur `/api/auth/*` (par exemple 20 requêtes par minute et par IP) et sur `/api/live-audio/*` selon la fréquentation constatée. Vérifier ensuite l'effet avec quelques requêtes répétées.

## Diffusion audio en direct (ADR-021)
Aucune configuration supplémentaire : tables créées par la migration 0019. Surveiller la taille de la base Neon et la bande passante Vercel lors des premières diffusions réelles ; le son est supprimé 60 s après la fin.
