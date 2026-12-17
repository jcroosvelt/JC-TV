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

## Implémenté (Lot 5)
- `GET /api/config` (public) : nom, thème, langues, modules, contact. Lue par l'application au démarrage : c'est le mécanisme de personnalisation par église.
- `PUT /api/admin/settings` (church.manage) : validation stricte (couleurs #RRGGBB, modules et langues en liste blanche, https pour les liens).
- `GET/POST /api/events`, `PATCH /api/events/:id`, `POST/DELETE /api/events/:id/register` (membre connecté), `GET /api/events/:id/registrations` (content.write, tracé dans l'audit) ; `GET/POST /api/groups`, `PATCH /api/groups/:id`. Capacité garantie par verrou de ligne ; la base interdit de rattacher une inscription à l'événement d'une autre église.
- `GET/POST /api/announcements`, `PATCH /api/announcements/:id` : les membres voient le publié ; content.write voit tout.
- Interface : `/login`, `/dashboard`.

## Implémenté (Lot 7)
- Tables `daily_readings` et `daily_prayers` (une par jour et par église, RLS). Brouillon/publié.
- `GET /api/daily?date=AAAA-MM-JJ` (session requise ; sans date = aujourd'hui dans le fuseau de l'église ; publié uniquement).
- `GET /api/admin/daily?from&to`, `PUT /api/admin/daily/reading/:date`, `PUT /api/admin/daily/prayer/:date` (content.write).
- Mobile : `ReadingSection` (accueil, si module `reading`), `PrayerPage` (rubrique `prayer`), navigation jour par jour.
