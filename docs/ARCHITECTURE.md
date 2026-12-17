# Architecture

*Ce document décrit l'architecture implémentée. À ce stade (Lot 1) seule la structure existe.*

## Cible
- `apps/mobile` : Flutter, un flavor par église.
- `apps/admin` : Next.js + TypeScript, tableau de bord et API unique pour le mobile.
- `database` : Neon PostgreSQL, migrations Drizzle, RLS.
- Déploiement : GitHub Actions + Vercel (Preview / Production).
Voir MASTER_PROMPT §6.

## Implémenté (Lot 3)
- `apps/admin` : Next.js 15 (App Router). Une instance = une église (`CHURCH_SLUG`).
- Toute requête SQL passe par `withChurch()` : transaction, `SET LOCAL ROLE app_user`, contexte d'église.
- API : `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, `POST /api/invitations`, `POST /api/invitations/accept`.
- Premier administrateur : `pnpm --filter @jc-tv/admin create-admin` (variables CHURCH_SLUG, ADMIN_EMAIL, ADMIN_PASSWORD, DATABASE_URL).
