# Décisions (ADR)

## ADR-001 — Une application par église (2026-12-17)
**Décision :** chaque église a sa propre application et sa propre fiche de boutique. Le code est commun (Flutter « flavors », configuration par église).
**Pourquoi :** demande du commanditaire ; simplifie l'isolation des données et l'identité visuelle.
**Conséquences :** les tables métier gardent un `church_id` (MASTER_PROMPT §2.1) pour permettre un hébergement mutualisé plus tard. Chaque église publiée = une fiche App Store/Google Play à gérer.

## ADR-002 — Textes bibliques (2026-12-17)
**Décision :** les traductions sont une source de données interchangeable avec champs `licence` et `source` obligatoires. Seules des traductions du domaine public ou autorisées sont intégrées.
**Pourquoi :** AELF, Bible de Jérusalem et TOB sont protégées ; des versions françaises catholiques du domaine public existent (ex. Crampon 1923, à vérifier). À confirmer au Lot 7.

## ADR-003 — ORM et monorepo (proposé)
Drizzle (SQL explicite, RLS en migrations) ; monorepo pnpm. À confirmer au Lot 2.
