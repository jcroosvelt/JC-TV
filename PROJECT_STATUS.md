# État du projet

**Dernière mise à jour :** 2026-12-17
**Phase :** Lot 1 — Fondations du dépôt (en cours de validation)

## Lots
| Lot | Intitulé | État |
|---|---|---|
| 0 | Audit et cadrage | Terminé (rapport validé par le commanditaire) |
| 1 | Fondations du dépôt | Livré, à valider |
| 2 | Base de données | À faire |
| 3–15 | Voir MASTER_PROMPT §12 | À faire |

## Décisions confirmées
- Une application par église, code commun réutilisable (ADR-001).
- Textes bibliques : source interchangeable, licence enregistrée par traduction (ADR-002).

## Points ouverts
- Fournisseur d'authentification (avant Lot 3).
- Comptes à créer par le commanditaire : Neon, Vercel, Firebase, Apple Developer, Google Play (avant lots concernés).
- Source des textes bibliques et chants : à trancher au Lot 7 (domaine public vs licence).
- Flutter non installé dans l'environnement de développement : à installer avant le Lot 6.

## Commandes utiles
- `pnpm install` puis `pnpm check` : vérifie structure et secrets.
