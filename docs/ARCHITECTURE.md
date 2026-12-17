# Architecture

*Ce document décrit l'architecture implémentée. À ce stade (Lot 1) seule la structure existe.*

## Cible
- `apps/mobile` : Flutter, un flavor par église.
- `apps/admin` : Next.js + TypeScript, tableau de bord et API unique pour le mobile.
- `database` : Neon PostgreSQL, migrations Drizzle, RLS.
- Déploiement : GitHub Actions + Vercel (Preview / Production).
Voir MASTER_PROMPT §6.
