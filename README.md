# JC-TV — Plateforme d'applications pour églises (JC Multimedia)

Applications mobiles Android et iOS (Flutter) avec tableau de bord web (Next.js) et API, pour églises et communautés chrétiennes.

> **Modèle actuel** : une application dédiée par église, construite sur un socle de code commun réutilisable. Voir [DECISIONS](docs/DECISIONS.md) (ADR-001).

## Documents de référence
| Document | Rôle |
|---|---|
| [MASTER_PROMPT.md](MASTER_PROMPT.md) | Cahier des charges permanent (le PDF fait foi) |
| [PROJECT_STATUS.md](PROJECT_STATUS.md) | État réel : lot actif, lots terminés, points ouverts |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Architecture réellement implémentée |
| [docs/SECURITY.md](docs/SECURITY.md) | Règles de sécurité et d'isolation |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Environnements et déploiement |
| [docs/DECISIONS.md](docs/DECISIONS.md) | Journal des décisions (ADR) |
| [CHANGELOG.md](CHANGELOG.md) | Historique des changements |

## Structure
```
apps/mobile/   Application Flutter (Android / iOS)
apps/admin/    Tableau de bord + API (Next.js, TypeScript)
packages/shared/ Contrats partagés côté TypeScript
database/      Schéma, migrations, seeds (données fictives)
docs/          Documentation
```

## Démarrage local
Prérequis : Node 22+, pnpm 10+ (Flutter requis à partir du Lot 6).
```bash
pnpm install
pnpm check      # vérifie la structure du dépôt et l'absence de secrets
```
Copier `.env.example` vers `.env.local` et renseigner les valeurs (jamais de secret dans Git).
