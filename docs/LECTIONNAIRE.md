# Lectures du jour (lectionnaire) — synchronisation AELF

## Ce qui est fait
- Source : API publique de l'AELF (`https://api.aelf.org/v1/messes/AAAA-MM-JJ/<zone>`), lectionnaire liturgique francophone : lectures, psaume avec refrain, acclamation, Évangile, avec leurs références.
- `apps/admin/src/lib/aelf.ts` importe aujourd'hui + 3 jours à chaque passage de la tâche planifiée (`/api/jobs/run`), au fuseau de l'église. Texte HTML converti en texte brut, publié avec traduction « Lectionnaire AELF » et la source nommée dans l'app (« AELF — … (aelf.org) »).
- **Jamais d'écrasement** d'une lecture saisie par l'église ; réponse inattendue ou erreur réseau = rien d'écrit, nouvel essai au passage suivant.
- Rien n'est copié dans le dépôt : les textes sont lus à la demande puis stockés dans la base de l'église.

## Activation (activée par défaut, décision du propriétaire du projet)
Aucune variable requise : la synchronisation tourne dès que la tâche planifiée est active (`CRON_SECRET` défini). Pour la couper : `AELF_SYNC=0`. Réglage optionnel : `AELF_ZONE` (`romain` par défaut (calendrier universel, choix du propriétaire) ; aussi `afrique`, `france`, `belgique`, `canada`, `luxembourg`, `suisse`). Calendrier régional : choisir la zone la plus proche du calendrier de l'église.

## Statut de réutilisation (décision du propriétaire)
Les textes du lectionnaire sont © AELF. Aucune condition de réutilisation écrite n'a été trouvée sur aelf.org. Le propriétaire a décidé d'utiliser l'API sans accord écrit, car cette partie de l'app n'est pas commerciale (usage gratuit, sans publicité ni vente). Cette décision est la sienne et n'est pas une autorisation de l'AELF : si l'usage devenait commercial, ou si l'AELF le demandait, mettre `AELF_SYNC=0` (la saisie manuelle fonctionne comme avant). La source reste affichée dans l'app.

## Limites
- Messe du jour uniquement (pas les messes de vigile/nuit ; une seule messe par jour).
- Pas de lectionnaire hors ligne complet : seuls les jours importés sont disponibles ; le mode hors ligne (Lot 13) mettra en cache les jours déjà lus.
- Pas d'évangéliaire illustré ni de commentaires : l'AELF fournit les textes, pas de méditation.
- Si l'AELF change le format de son API, l'import s'arrête proprement (tests sur la forme attendue).

## Synchronisation sur 30 jours, sections et contexte (migration 0014)

- La synchronisation importe aujourd'hui + 30 jours (6 requêtes AELF en parallèle, fonction Vercel limitée à 60 s). Le cron Vercel Hobby ne passe qu'une fois par jour (13:17 UTC) ; pour tester tout de suite : tableau de bord → Lecture et prière du jour → « Synchroniser maintenant » (`POST /api/admin/daily/sync`, permission `content.write`, 6 appels/minute). « Tout réimporter » rafraîchit les lectures de source AELF uniquement ; une saisie manuelle n'est jamais écrasée.
- Sections stockées (`daily_readings.sections`, jsonb) : Première lecture, Psaume (ou cantique), Évangile ; Deuxième lecture seulement les dimanches, solennités et fêtes.
- Contexte (`daily_readings.context`) : jour, semaine et temps liturgique, année (A/B/C calculée pour les dimanches si l'API ne la donne pas), couleur, nom de la fête/du saint.
