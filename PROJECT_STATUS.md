# État du projet

**Dernière mise à jour :** 2026-12-17
**Phase :** Lot 5 — Tableau de bord d'église (livré, à valider)

## Lots
| Lot | Intitulé | État |
|---|---|---|
| 0 | Audit et cadrage | Terminé (rapport validé par le commanditaire) |
| 1 | Fondations du dépôt | Terminé |
| 2 | Base de données et isolation | Terminé (7 tests) |
| 3 | Authentification et rôles | Terminé (17 tests) |
| 4 | Plateforme centrale JC Multimedia | Reporté (une instance par église pour l'instant) |
| 5 | Tableau de bord d'église (réglages, annonces, /api/config) | Livré, à valider (12 tests + essai navigateur) |
| 6–15 | Voir MASTER_PROMPT §12 | À faire |

## Décisions confirmées
- Une application par église, code commun réutilisable (ADR-001).
- APK Android natif distribué directement (ADR-005) ET publication possible sur les stores, iOS inclus (ADR-006). Risques stores listés dans ADR-006.
- Serveur : Vercel + Neon, une instance par église (non déployé : comptes à ouvrir).
- Tableau de bord web par église, installable sur ordinateur ; pilote les directs (ADR-005).
- Textes bibliques : source interchangeable, licence enregistrée par traduction (ADR-002).

## Points ouverts
- Envoi d'e-mails (invitations, mot de passe oublié) : fournisseur à choisir (lot Notifications). Pour l'instant l'invitation se transmet à la main.
- Comptes à créer par le commanditaire : Neon, Vercel (déploiement). Google Play Console et Apple Developer (voir ADR-006) quand on approchera de la publication.
- Clé de signature APK : à générer et conserver hors dépôt avant la première distribution.
- Source des textes bibliques et chants : à trancher au Lot 7 (domaine public vs licence).
- Flutter non installé dans l'environnement de développement : à installer avant le Lot 6.

## Commandes utiles
- `pnpm install` puis `pnpm check` : vérifie structure et secrets.
- `pnpm --filter @jc-tv/admin test` / `typecheck` / `build` : API (PostgreSQL de test requis).
- `pnpm --filter @jc-tv/database test` : tests d'isolation (PostgreSQL requis, voir database/README.md).
