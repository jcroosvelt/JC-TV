# État du projet

**Dernière mise à jour :** 2026-12-17
**Phase :** Lot 3 — Authentification et rôles (livré, à valider)

## Lots
| Lot | Intitulé | État |
|---|---|---|
| 0 | Audit et cadrage | Terminé (rapport validé par le commanditaire) |
| 1 | Fondations du dépôt | Terminé |
| 2 | Base de données et isolation | Terminé (7 tests) |
| 3 | Authentification et rôles | Livré, à valider (17 tests + essai sur serveur réel) |
| 4–15 | Voir MASTER_PROMPT §12 | À faire |

## Décisions confirmées
- Une application par église, code commun réutilisable (ADR-001).
- Pas de boutiques : APK Android natif distribué directement ; iOS reporté (ADR-005).
- Tableau de bord web par église, installable sur ordinateur ; pilote les directs (ADR-005).
- Textes bibliques : source interchangeable, licence enregistrée par traduction (ADR-002).

## Points ouverts
- Envoi d'e-mails (invitations, mot de passe oublié) : fournisseur à choisir (lot Notifications). Pour l'instant l'invitation se transmet à la main.
- Comptes à créer par le commanditaire : Neon, Vercel (déploiement). Notifications push : approche à valider hors Play Store (ADR-005).
- Clé de signature APK : à générer et conserver hors dépôt avant la première distribution.
- Source des textes bibliques et chants : à trancher au Lot 7 (domaine public vs licence).
- Flutter non installé dans l'environnement de développement : à installer avant le Lot 6.

## Commandes utiles
- `pnpm install` puis `pnpm check` : vérifie structure et secrets.
- `pnpm --filter @jc-tv/admin test` / `typecheck` / `build` : API (PostgreSQL de test requis).
- `pnpm --filter @jc-tv/database test` : tests d'isolation (PostgreSQL requis, voir database/README.md).
