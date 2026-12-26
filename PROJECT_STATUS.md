# État du projet

**Dernière mise à jour :** 2026-12-26
**Phase :** Lot 15 — Préproduction et publication (en cours) ; production en ligne pour Saint Jude De Meyotte

## Lots
| Lot | Intitulé | État |
|---|---|---|
| 0 | Audit et cadrage | Terminé (rapport validé par le commanditaire) |
| 1 | Fondations du dépôt | Terminé |
| 2 | Base de données et isolation | Terminé (7 tests) |
| 3 | Authentification et rôles | Terminé (17 tests) |
| 4 | Plateforme centrale JC Multimedia | Reporté (une instance par église pour l'instant) |
| 5 | Tableau de bord d'église (réglages, annonces, /api/config) | Livré, à valider (12 tests + essai navigateur) |
| 6 | Socle mobile Flutter + fabrication par église | Livré : 22 tests Flutter, APK de 29,8 Mo (ARM 32+64, Android 7.0+, ADR-009) fabriquée et vérifiée (identifiant, nom, permission réseau, signature par clé d'église). Non testée sur un téléphone/émulateur |
| 7 | Lecture du jour, méditation, commentaire, prière du jour | Livré : 12 tests serveur + 6 tests Flutter ; APK toujours 29,9 Mo. Annonces/actualités déjà au Lot 5 |
| 7b | Bible embarquée (lecteur, recherche, validateur) | Infrastructure livrée (canons catholique et protestant, plusieurs traductions) : 10 tests scripts + 40 tests Flutter. **Texte fourni : Bible Crampon 1923, catholique, 73 livres** (domaine public, source Wikisource) : voir docs/BIBLE.md pour les réserves (Psaumes en numérotation hébraïque, droits de l'édition 1923 à confirmer) |
| 8 | Calendrier et communautés : événements, inscriptions avec capacité, groupes/ministères | Livré : 13 tests serveur + 4 tests Flutter. Hors périmètre pour l'instant : localisation sur carte, rappels, adhésion à un groupe |
| 9A | Médias : directs (planifié/en cours/terminé), radio, enseignements/replays, droits obligatoires, lecteur audio/vidéo natif | Livré : 9 tests serveur + 3 tests Flutter ; APK 31,6 Mo (+1,7 Mo du lecteur). Lecture d'adresses https fournies par l'église |
| 9B | Émettre la caméra depuis le tableau de bord (Cloudflare Stream) | **Non commencé** : exige compte Cloudflare, jeton d'API, tarifs vérifiés et budget validé (ADR-007) |
| 10 | Espace membre : profil, mot de passe, sessions, intentions de prière (privées par défaut, mur anonyme sur consentement et validation), assistance pastorale (rendez-vous, rappel, cérémonie), export et suppression de données, conservation limitée | Livré : 20 tests serveur + 5 tests Flutter. Non fait : envoi d'e-mails, purge planifiée automatique (Lot 11), formulaires de cérémonie configurables par église, anniversaires (non collectés volontairement) |
| 11 | Notifications (préférences par catégorie, appareils, campagnes ciblées, boîte de réception in-app, fournisseur FCM prêt mais **non vérifié** sans compte Firebase), chat des directs (sondage, limite de débit, signalement, blocage, masquage, sanctions), tâches planifiées protégées par CRON_SECRET (retention, campagnes programmées), tableau de bord notifications + modération ; migration 0008 ; ADR-012 | Livré, à valider (push réel et enregistrement du jeton dans l'app non faits) |
| 12 | Boutique (catalogue, stock, commandes), dons, moyens de paiement configurables, paiements MANUELS déclarés puis vérifiés, remboursement tracé, rapprochement, export CSV, panneau du tableau de bord et pages de l'app | Livré : 26 tests serveur + 2 tests Flutter. Non fait : paiement en ligne (fournisseurs non vérifiés), notifications de commande, reçus, images téléversées, frais de livraison. Modules `shop`/`donations` non activés pour Saint Jude (voir ADR-015) |
| 12B | Architecture des paiements en ligne : interface fournisseur, notifications signées re-vérifiées, idempotence, expiration | Livré (sans fournisseur réel) : 18 tests avec un faux fournisseur. Écran « Payer en ligne » et limitation de débit (120/min) livrés. Non fait : tout fournisseur réel (voir docs/PAYMENTS.md) |
| 12C | Lectures du jour synchronisées depuis l'AELF (zone romain) | Livré, activé par défaut ; usage non commercial sans accord écrit, décision du propriétaire (docs/LECTIONNAIRE.md) |
| 13 | Mode hors ligne : cache de contenus autorisés, indicateurs de fraîcheur, actions sensibles réservées au réseau | Livré : 7 tests Flutter. Non fait : cache de la Bible déjà embarquée (inutile), file d'actions différées (volontairement absente, ADR-017), cache des groupes, essai sur appareil réel (voir ADR-017) |
| 9C | Radio en arrière-plan (service de premier plan, notification), bouton radio sur l'accueil | Livré (tests avec faux moteur ; essai sur appareil réel à faire) |
| 14 | Durcissement et tests | Livré en partie : audit d'isolation automatique, index (0012 appliquée sur Neon), CSP/HSTS, dépendances sans alerte, tests d'accessibilité, sauvegarde/restauration testée en local. Limitation par IP livrée au Lot 17. Non fait : test de charge, TalkBack réel, restauration sur Neon (voir docs/SECURITY.md) |
| 12D | Mur de prière communautaire (pseudo, commentaires, « Je vais prier pour vous »), bibliothèque de prières administrable (33 prières importées) | Livré (migrations 0015, 0016) |
| 16 | Équipe et membres : liste, recherche, changement de rôle, suspension/rétablissement (sessions fermées), garde-fous anti-élévation de privilèges, journal d'audit | Livré (4 tests serveur ; aucune migration). Invitations par e-mail toujours en attente du fournisseur d'e-mails |
| 17 | Limitation par adresse IP : connexion 30/min, inscription 10/10 min, acceptation d'invitation 10/10 min (en plus du verrouillage par compte) | Livré (2 tests). Compteur par instance serverless : limite globale à régler dans le pare-feu Vercel (docs/DEPLOYMENT.md) |
| 18 | Mot de passe oublié (demande à l'administrateur, lien à usage unique 24 h), bouton radio toujours visible sur l'accueil, architecture vidéo/direct (contrat fournisseur, faux fournisseur, adaptateur Cloudflare non vérifié) | Livré : migration 0018, 8 tests serveur, 2 tests Flutter ; vidéo : architecture seulement (docs/VIDEO.md, ADR-019) |
| 19 | Diffusion audio en direct depuis le tableau de bord (micro → MP3 → HLS audio sur Vercel+Neon, sans Cloudflare) | Fait, testé (7 tests + essai Chromium avec micro simulé + lecture ffprobe). **Non vérifié** : écoute sur un vrai téléphone, vrai micro, charge réelle |
| 20 | Modération des commentaires du mur de prière (liste + suppression par le personnel) | Fait, testé (212 tests + essai navigateur). Pas d'APK à refaire (dashboard/serveur) |
| 15 | Préproduction et publication | **En cours** : CI au vert, production en ligne, pages légales publiques et suppression de compte livrées ; reste clé de signature, compte Play, Firebase, essais sur téléphone (docs/RELEASE.md) |
| 21 | Notifications automatiques (ADR-024) | Fait, testé (5 tests + essai navigateur). **Non vérifié** : réception sur un vrai appareil |
| 22 | Notifications Android (Firebase, ADR-026) | Code livré et compilé ; **en attente** du projet Firebase du propriétaire. Aucun envoi réel vérifié |

## Décisions confirmées
- Une application par église, code commun réutilisable (ADR-001).
- APK Android natif distribué directement (ADR-005) ET publication possible sur les stores, iOS inclus (ADR-006). Risques stores listés dans ADR-006.
- Serveur : Vercel + Neon, une instance par église (non déployé : comptes à ouvrir).
- Tableau de bord web par église, installable sur ordinateur ; pilote les directs (ADR-005).
- Textes bibliques : source interchangeable, licence enregistrée par traduction (ADR-002).

## Règles de travail
- Chaque modification est poussée sur la branche de travail ET sur `main` (consigne du commanditaire).

## Points ouverts
- Textes bibliques : l'église saisit elle-même texte, traduction et source (obligatoires). Aucun texte biblique n'est embarqué. **Bible embarquée : Crampon 1923** (bible/crampon-1923.json, générée depuis Wikisource, jamais écrite de mémoire).
- Pas d'import en lot ni de planification automatique des lectures : saisie jour par jour (à améliorer si besoin).
- La CI Flutter (GitHub Actions) vient d'être ajoutée et n'a PAS encore tourné.
- L'APK n'a jamais été lancée sur un appareil ou un émulateur (pas disponible ici) : test sur un vrai téléphone à faire par le commanditaire.
- Icône et écran de démarrage par église : non faits (lot 6 bis).
- Direct depuis le tableau de bord : Cloudflare Stream retenu (ADR-007), à chiffrer et vérifier avant le Lot 9.
- Envoi d'e-mails (invitations, mot de passe oublié) : fournisseur à choisir (lot Notifications). Pour l'instant l'invitation se transmet à la main.
- Comptes à créer par le commanditaire : Neon, Vercel (déploiement). Google Play Console et Apple Developer (voir ADR-006) quand on approchera de la publication.
- Clé de signature APK : à générer et conserver hors dépôt avant la première distribution.
- Source des textes bibliques et chants : à trancher au Lot 7 (domaine public vs licence).
- Outils installés dans l'environnement de dev (hors dépôt) : Flutter 3.50.3, SDK Android 35 dans /opt/tools. À réinstaller si la session est recréée.

- Notifications de l'application web (Web Push) : code, tests et interface livrés, **jamais envoyés sur un vrai appareil** ; clés créées automatiquement par le serveur (ADR-025). Radio en arrière-plan sur iPhone : au mieux (Media Session), non garantie par iOS, non vérifiée.
- Radio : répétition et « passer au suivant » livrés (migration 0024, à appliquer sur Neon avant déploiement) ; pas de pause ni de réorganisation de la file.
- Fin automatique des directs YouTube : détection dans l'app + vérification serveur (3 constats) ; format de page YouTube **non vérifié** (hôte inaccessible d'ici).
- Règle du propriétaire : **toujours demander avant de fabriquer un APK** (universel 32 + 64 bits quand il le demande).

## Commandes utiles
- `pnpm install` puis `pnpm check` : vérifie structure et secrets.
- `pnpm --filter @jc-tv/admin test` / `typecheck` / `build` : API (PostgreSQL de test requis).
- `pnpm --filter @jc-tv/database test` : tests d'isolation (PostgreSQL requis, voir database/README.md).

## Première église en production : Saint Jude De Meyotte (« Saint Jude TV »)
- Base Neon `jc-tv` : église créée (slug `saint-jude-meyotte`, fuseau America/Port-au-Prince, langue fr uniquement), 6 rôles et leurs permissions. Aucun utilisateur ni contenu.
- `churches/saint-jude-meyotte/church.json` : nom de l'app « Saint Jude TV », identifiant `online.jcmultimedia.saintjude` (**définitif une fois publié**, à confirmer), `apiBaseUrl` encore factice : à remplacer par l'adresse Vercel réelle avant de fabriquer l'APK.
- Reste à faire : premier administrateur (e-mail à fournir), déploiement Vercel (`DATABASE_URL`, `CHURCH_SLUG=saint-jude-meyotte`, `CRON_SECRET`), logo/icône, textes bibliques réels.
- Premier administrateur : j.roosvelt11@gmail.com (demandé par le commanditaire). Page `/invitation#token=…` ajoutée : la personne choisit son propre mot de passe. L'invitation (valable 7 jours, usage unique) se crée juste après le déploiement Vercel.

## Lot 23 — Gestion dans l'application
Fait et vérifié (tests, version web, compilation Android). À vérifier sur un téléphone : envoi de fichiers, micro, export CSV. Nouvel APK à fabriquer sur accord.

## Lot 24 — Direct vidéo depuis le téléphone
Code, tests et compilation Android faits. Non testé en réel : attend le compte Cloudflare Stream, les variables Vercel et un nouvel APK (sur accord).
