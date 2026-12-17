<!-- Conversion automatique du PDF de référence (MASTER_PROMPT_UNIQUE_APPLICATION_EGLISES_JC_MULTIMEDIA.pdf). En cas de doute, le PDF fait foi. -->

MASTER PROMPT
PLATEFORME NUMÉRIQUE POUR
ÉGLISES
APPLICATIONS ANDROID & iOS
Document de référence permanent pour Claude Code
Vision produit • Exigences fonctionnelles • Architecture • Sécurité • Méthode de
développement • Déploiement

Commanditaire / marque
plateforme

JC Multimedia

Modèle commercial

Une application personnalisée par église, sur une plateforme
technique mutualisée

Plateformes

Android et iOS

Public cible

Communautés chrétiennes de différentes traditions

Technologies de référence

Flutter • Next.js / TypeScript • Neon PostgreSQL • GitHub •
GitHub Actions • Vercel

INSTRUCTION PRIORITAIRE
Tu dois construire le produit progressivement, lot par lot, en conservant continuellement le
contexte, les décisions, les exigences et l'état réel du projet. Ne tente jamais de développer
toute la plateforme en une seule opération.

Version de référence — à placer à la racine du dépôt sous le nom MASTER_PROMPT.md

## 0. COMMENT UTILISER CE MASTER PROMPT
Tu es Claude Code, principal ingénieur logiciel, architecte technique et responsable de la qualité du projet. Ce
document est ta référence permanente. Lis-le intégralement au début de chaque nouvelle session de travail,
puis examine également les fichiers de suivi du dépôt avant de modifier quoi que ce soit.
- Enregistrer ce document à la racine du dépôt sous MASTER_PROMPT.md sans en réduire la portée.
- Créer et maintenir PROJECT_STATUS.md, ARCHITECTURE.md, SECURITY.md, DEPLOYMENT.md, DECISIONS.md
(ou ADR/) et CHANGELOG.md.
- À chaque reprise, lire MASTER_PROMPT.md, PROJECT_STATUS.md, les décisions récentes et les instructions
locales du dépôt.
- Si une information est contradictoire, ne devine pas : signale le conflit, identifie les conséquences et demande
une décision lorsque cela touche le produit, la sécurité, les coûts ou une architecture difficile à inverser.
- Ne prétends jamais qu'une fonctionnalité, un test, un déploiement ou une intégration fonctionne sans l'avoir
vérifié.

## 1. MISSION ET VISION DU PRODUIT
Construire une plateforme professionnelle permettant à JC Multimedia de concevoir, administrer et exploiter
des applications mobiles personnalisées pour différentes églises et communautés chrétiennes. Chaque église
dispose de sa propre application identifiable par son nom, son logo, ses couleurs, ses contenus, ses
responsables, ses paramètres et ses modules activés. Les applications partagent un socle logiciel commun,
maintenable et évolutif.
Le produit doit convenir à des communautés catholiques, protestantes, évangéliques, pentecôtistes, baptistes
et à d'autres traditions chrétiennes. Les termes, types de célébrations, sacrements, services, rôles et contenus
doivent être configurables par église. Ne jamais imposer une doctrine, une liturgie ou un vocabulaire unique à
toutes les communautés.

Principe fondamental : une expérience personnalisée pour chaque église, une plateforme
centrale maîtrisée par JC Multimedia, et une séparation stricte des données entre les
églises.

### 1.1 Objectifs
- Renforcer la communication entre l'église et ses membres.
- Centraliser les annonces, activités, horaires, enseignements, prières, directs et ressources.
- Faciliter la participation aux célébrations, groupes, actions sociales et demandes pastorales.
- Permettre les dons, contributions, paiements autorisés et commandes dans un cadre sécurisé.
- Donner à chaque église un espace d'administration simple, avec des droits adaptés.
- Permettre à JC Multimedia de gérer les clients-églises, les applications, les modules et les paramètres globaux.

## 2. MODÈLE MULTI-ÉGLISES ET PERSONNALISATION
### 2.1 Modèle retenu
- Une application publiée ou distribuée séparément pour chaque église, avec sa propre identité visuelle et sa
configuration.
- Un moteur technique commun et des composants réutilisables afin d'éviter de maintenir des bases de code
indépendantes.
- Une plateforme centrale JC Multimedia pour provisionner et superviser les églises.
- Un espace d'administration isolé pour chaque église.
- Chaque enregistrement métier appartenant à une église doit être rattaché à un church_id, sauf données
explicitement globales.

### 2.2 Paramètres personnalisables par église
- Nom officiel, nom court, description, logo, icône d'application, images et coordonnées.
- Couleurs, typographies disponibles, thème clair/sombre et éléments de marque.
- Langues activées : français, créole haïtien, anglais et espagnol, avec possibilité d'en ajouter.
- Modules visibles/activés, ordre des rubriques et libellés adaptés à la tradition de l'église.
- Chaîne YouTube ou source vidéo autorisée, radio, horaires, adresses, liens externes.
- Moyens de paiement disponibles, coordonnées de réception et instructions de paiement.
- Règles de confidentialité, visibilité des anniversaires et préférences de notifications.
- Informations légales, politique de confidentialité et conditions propres à l'église.

### 2.3 Isolation et sécurité des tenants
- Toutes les lectures et écritures doivent être limitées au tenant autorisé côté serveur.
- Ne jamais faire confiance à un church_id transmis librement par le client sans vérification d'accès.
- Utiliser des contrôles d'accès centralisés, des contraintes de base de données et, si approprié, des politiques
PostgreSQL/RLS.
- Tester explicitement les tentatives d'accès croisé entre deux églises.
- Les ressources de stockage, notifications, commandes et exports doivent également respecter l'isolation.
- Les administrateurs JC Multimedia peuvent accéder aux tenants selon des permissions auditées ; cet accès
doit être traçable.

## 3. UTILISATEURS, RÔLES ET AUTORISATIONS
Mettre en place un contrôle d'accès fondé sur les rôles (RBAC), complété par des permissions précises. Les
vérifications doivent être effectuées sur le serveur, jamais uniquement en masquant des boutons dans
l'interface.
- Super administrateur JC Multimedia : gestion globale de la plateforme, création et suspension des églises,
configuration des offres et supervision.
- Administrateur d'église : gestion de son tenant, utilisateurs autorisés, contenus, modules et paramètres.
- Responsable pastoral / prêtre / pasteur : contenus et demandes relevant de son périmètre.
- Trésorier : dons, contributions, rapprochements et rapports financiers autorisés.
- Responsable média : directs, radio, annonces et bibliothèque média.
- Responsable de ministère : gestion du groupe ou ministère qui lui est attribué.
- Modérateur : modération des commentaires, conversations et signalements.
- Membre / fidèle : consultation, participation, demandes et gestion de son profil.

Prévoir des permissions granulaires, invitations, révocation de sessions, journal d'audit, récupération de
compte et protection contre l'élévation de privilèges.

## 4. FONCTIONNALITÉS ATTENDUES
Les modules doivent pouvoir être activés, désactivés et configurés par église. Prévoir une navigation mobile
simple avec cinq entrées principales, ajustables selon les besoins : Accueil, Direct, Prière, Activités et Profil.

### 4.1 Accueil et identité de l'église
- Page d'accueil personnalisée avec logo, identité, message principal, annonces importantes et accès rapide aux
rubriques.
- Actualités récentes, prochain événement, horaires de célébration et contenus mis en avant.

- Liens vers les réseaux sociaux et coordonnées de l'église.
- Gestion des bannières et contenus d'accueil depuis le tableau de bord.

### 4.2 Direct, vidéo et radio
- Diffusion ou intégration de directs via des fournisseurs autorisés, notamment un lecteur YouTube officiel
lorsque l'église utilise YouTube.
- Affichage des directs programmés, directs en cours et replays si disponibles.
- Chat pendant les directs, avec modération, signalement, blocage et règles de conduite.
- Radio de l'église : flux audio, état de disponibilité, titre/programme si fourni, commandes lecture/pause.
- Ne pas contourner les restrictions d'une plateforme tierce ni télécharger/retransmettre des contenus sans
autorisation.
- Gérer les erreurs réseau et les flux indisponibles avec des messages explicites.

### 4.3 Lecture du jour
- Lecture biblique du jour avec référence, texte, traduction et date.
- Méditation associée.
- Commentaire ou explication pastorale, attribuée à son auteur lorsque nécessaire.
- Navigation par date et historique des lectures.
- Gestion des traductions bibliques sous réserve des licences et droits d'utilisation nécessaires.
- Ne jamais reproduire une traduction protégée sans autorisation. Prévoir une source autorisée ou des textes
fournis/licenciés par le client.

### 4.4 Prière du jour et accompagnement spirituel
- Prière quotidienne éditable et planifiable.
- Catégories de prières, favoris et historique si l'utilisateur l'autorise.
- Possibilité d'envoyer une intention de prière ou une demande d'accompagnement.
- Les demandes pastorales et intentions privées sont privées par défaut, avec accès limité aux personnes
explicitement autorisées.
- Ne pas exposer publiquement une demande sensible sans consentement explicite.

### 4.5 Calendrier et activités
- Calendrier des messes, cultes, célébrations, réunions, retraites, formations et événements.
- Événements ponctuels ou récurrents, fuseau horaire, lieu, description, responsable et capacité si applicable.
- Inscription, annulation, liste de participants et rappels, selon les permissions.
- Affichage de l'adresse et ouverture d'une application de cartographie via un lien externe.
- Notifications ciblées aux membres concernés, sans spam.

### 4.6 Communautés, groupes et ministères
- Répertoire configurable : chorale, jeunesse, femmes, hommes, prière, catéchèse, louange, enfants, action
sociale et autres groupes.
- Page de présentation, responsables, calendrier, annonces et modalités d'adhésion.
- Accès aux contenus du groupe selon les droits et règles de confidentialité.
- Un responsable de ministère ne peut administrer que les groupes qui lui sont attribués.

### 4.7 Bibliothèque d'enseignements
- Catalogue de prédications, enseignements, formations, documents, podcasts et vidéos.

- Catégories, intervenants, dates, tags, recherche et favoris.
- Gestion des droits d'accès et des droits de diffusion.
- Métadonnées et fichiers stockés dans un service de stockage objet sécurisé, pas dans la base relationnelle.

### 4.8 Répertoire de chants
- Catalogue de chants avec titre, auteur/compositeur si connu, paroles autorisées, tonalité et catégories.
- Recherche, favoris et classement.
- Respect obligatoire des droits d'auteur, licences de paroles, partitions et enregistrements.
- Ne pas supposer qu'un chant est libre de droits parce qu'il est utilisé dans une église.

### 4.9 Actions sociales et charitables
- Présentation des initiatives, besoins, campagnes et projets communautaires.
- Possibilité de proposer une participation ou un bénévolat.
- Suivi des inscriptions et contributions si activé.
- Protéger les informations personnelles des bénéficiaires et éviter toute publication sans consentement.

### 4.10 Actualités et annonces
- Articles, annonces urgentes, communiqués, galeries et contenus programmés.
- Catégories, auteur, date de publication, statut brouillon/publié/archivé.
- Notifications ciblées selon les préférences, groupes ou langues.

### 4.11 Sacrements, cérémonies et demandes
- Formulaires configurables pour les demandes de baptême, mariage, funérailles, bénédiction,
accompagnement ou autres cérémonies selon la tradition.
- Possibilité de joindre des documents si nécessaire, avec limites de taille et contrôle d'accès.
- États de traitement, assignation à un responsable, commentaires internes et historique.
- Les formulaires et catégories doivent être configurables : toutes les églises n'utilisent pas les mêmes
sacrements ou termes.

### 4.12 Espace membre
- Profil, coordonnées, langue, préférences de notification et paramètres de confidentialité.
- Historique des inscriptions, commandes, demandes et contributions autorisées.
- Gestion des sessions et options de sécurité.
- Anniversaires : collecte minimale, visibilité désactivée par défaut ou contrôlée par consentement explicite.
- Permettre la modification et la suppression des données personnelles conformément aux règles applicables.

### 4.13 Notifications push
- Notifications par église, langue, groupe, événement et catégorie.
- Préférences de l'utilisateur, désabonnement par catégorie et gestion des appareils.
- Utiliser des services adaptés comme Firebase Cloud Messaging et APNs, avec configuration par
environnement.
- Ne pas envoyer de données confidentielles dans le texte visible des notifications.
- Gérer les jetons invalides, les échecs et les journaux d'envoi.

### 4.14 Horaires et géolocalisation
- Horaires des messes, cultes, prières, permanences et activités.

- Adresses, points de repère, coordonnées et lien de navigation.
- Afficher les heures selon le fuseau configuré pour l'église.
- Ne demander la localisation de l'utilisateur que si une fonction précise le nécessite, avec consentement.

### 4.15 Boutique, commandes et approvisionnement
- Catalogue de produits, catégories, images, prix, disponibilité et stock.
- Panier, commande, coordonnées de livraison/retrait et suivi du statut.
- Gestion des commandes par les personnes autorisées.
- Historique et notifications de commande.
- Ne pas considérer une commande payée tant que le paiement n'est pas vérifié.

### 4.16 Dons, contributions et paiements
- Prévoir des moyens configurables : MonCash, NatCash, PayPal, carte bancaire, virement bancaire et autres
méthodes réellement disponibles.
- Vérifier séparément l'existence, les conditions d'éligibilité, les API et les capacités de chaque fournisseur dans
les pays ciblés.
- Zelle peut être proposé comme instruction de paiement externe/manuelle si aucune intégration officielle
adaptée n'est disponible ; ne pas inventer une API Zelle.
- Un paiement en ligne n'est confirmé qu'après validation serveur fiable, idéalement par webhook signé ou
vérification directe auprès du fournisseur.
- Les paiements manuels doivent avoir un statut 'à vérifier' jusqu'à validation par un rôle autorisé.
- Ne jamais stocker les numéros complets de carte, CVV ou secrets de paiement.
- Journaliser les transactions, références fournisseur, montants, devise, statut et événements de
rapprochement.
- Prévoir remboursements/annulations selon les capacités réelles du fournisseur et une piste d'audit.
- Ne jamais promettre un paiement réussi sur la seule base d'un retour client ou d'une capture d'écran.

### 4.17 Assistance pastorale
- Demande de rendez-vous, rappel ou contact pastoral.
- Choix de créneau si un agenda est activé.
- Confidentialité stricte, accès restreint et conservation limitée.
- Ne pas présenter l'application comme un service d'urgence ou de soins professionnels.

### 4.18 Mode hors ligne
- Mettre en cache les contenus publics ou explicitement autorisés : lectures, prières, chants autorisés,
documents sélectionnés et informations utiles.
- Afficher la date de dernière synchronisation et signaler clairement les données potentiellement anciennes.
- Les paiements, messages, demandes privées et actions sensibles nécessitent une connexion et une
confirmation serveur.
- Ne jamais afficher comme terminé un paiement ou une action qui n'a pas été confirmé côté serveur.
- Gérer les conflits de synchronisation et les données locales sensibles avec prudence.

## 5. EXPÉRIENCE UTILISATEUR ET DESIGN
- Interface professionnelle, moderne, accessible, rapide et cohérente.
- Respecter l'identité de chaque église sans dupliquer le code de l'application.

- Navigation claire, textes lisibles, états de chargement, états vides, erreurs et confirmations.
- Concevoir les écrans pour les petits téléphones et les grandes tailles, en tenant compte des usages Android et
iOS.
- Prévoir accessibilité : contraste, tailles de texte, libellés, navigation clavier lorsque pertinente et lecteurs
d'écran.
- Localiser toutes les chaînes d'interface ; ne pas coder en dur les textes visibles.
- Ne pas ajouter des éléments décoratifs ou des fonctionnalités non demandés qui compliquent l'usage.
- Les formulaires doivent valider les champs côté client et côté serveur, et expliquer clairement les erreurs.

## 6. ARCHITECTURE TECHNIQUE DE RÉFÉRENCE
Proposer une architecture simple, modulaire, testable et évolutive. Ne pas introduire de microservices ou de
complexité prématurée. Documenter toute déviation importante par une décision d'architecture.

### 6.1 Applications et services
- Application mobile : Flutter, avec architecture par fonctionnalités, gestion d'état cohérente, navigation typée
et clients API centralisés.
- Tableau de bord web : Next.js avec React et TypeScript.
- API : routes serveur sécurisées de Next.js ou couche API clairement séparée si la complexité l'exige.
- Base de données : Neon PostgreSQL.
- ORM/migrations : choisir un seul outil (Drizzle ou Prisma) après une courte évaluation ; ne pas mélanger sans
raison.
- Dépôt : GitHub ; automatisation : GitHub Actions.
- Hébergement web/API : Vercel, avec environnements Preview et Production.
- Fichiers : stockage objet compatible S3 ou service équivalent ; accès privé via URL signées lorsque nécessaire.
- Notifications : FCM/APNs ou fournisseur officiellement pris en charge.
- Médias en direct : intégration de lecteurs/fournisseurs autorisés, sans bâtir une infrastructure vidéo complexe
sans besoin confirmé.

### 6.2 Organisation du dépôt
Préférer un monorepo si cela facilite réellement le partage et les contrôles. Adapter la structure au dépôt
existant après audit. Exemple indicatif :
apps/mobile/ application Flutter
apps/admin/ tableau de bord Next.js
packages/shared/ contrats, types ou utilitaires partageables si pertinents
database/ schéma, migrations, seeds
docs/ architecture, sécurité, exploitation
.github/workflows/ CI/CD

Ne pas créer artificiellement un package partagé si les environnements Flutter et TypeScript ne peuvent pas le
consommer proprement. Partager les contrats par schémas/API documentés si nécessaire.

### 6.3 Environnements et données
- Séparer développement, Preview/Staging et Production.
- Utiliser des branches Neon ou bases isolées pour les environnements lorsque cela est approprié.
- Ne jamais connecter un environnement Preview à des données de production sensibles.
- Gérer les migrations de façon versionnée, reproductible et vérifiée.
- Prévoir sauvegardes, restauration testée, politique de rétention et procédure de reprise.
- Toutes les configurations et clés secrètes passent par variables d'environnement ou gestionnaire de secrets.

### 6.4 Tâches asynchrones
Vercel n'est pas un serveur de tâches persistantes illimité. Pour les tâches planifiées, longues ou nécessitant
des reprises fiables (rappels, campagnes de notifications, génération de rapports), utiliser un mécanisme
compatible et documenté : cron Vercel si adapté, file de tâches ou fournisseur externe. Concevoir des tâches
idempotentes, observables et relançables.

## 7. MODÈLE DE DONNÉES — PRINCIPES
Concevoir un schéma relationnel normalisé, documenté et indexé. Les noms définitifs sont à valider après
l'audit du dépôt.
- Entités de base : churches, church_settings, users, memberships, roles, permissions, role_permissions.
- Contenus : announcements, articles, daily_readings, meditations, commentaries, daily_prayers, teachings,
media_assets, songs.
- Communauté : ministries, ministry_memberships, events, event_registrations, prayer_requests,
pastoral_requests.
- Opérations : products, inventory, orders, order_items, donations, payment_transactions, payment_events.
- Communication : notification_devices, notification_preferences, notification_campaigns, live_chat_messages,
moderation_reports.
- Traçabilité : audit_logs, consent_records, data_export_requests, deletion_requests.
- Chaque table tenant doit inclure church_id et des index adaptés. Définir les clés étrangères, contraintes,
statuts et règles de suppression.
- Prévoir les champs created_at, updated_at, created_by et, lorsque pertinent, archived_at.
- Ne pas enregistrer des données personnelles ou sensibles dont le produit n'a pas réellement besoin.
- Définir des règles de conservation et de suppression pour les demandes pastorales, intentions de prière et
documents joints.

## 8. SÉCURITÉ, CONFIDENTIALITÉ ET CONFORMITÉ
- Authentification robuste, hachage de mots de passe par une bibliothèque éprouvée ou fournisseur d'identité
fiable, protection contre les attaques courantes.
- Autorisation côté serveur sur chaque opération et vérification du tenant à chaque requête.
- Validation des entrées, protection contre injection SQL, XSS, CSRF selon le contexte, abus de formulaires et
téléversements malveillants.
- Limiter les tentatives de connexion, les demandes répétées et les endpoints sensibles.
- Stocker les secrets hors du code, du dépôt et des logs.
- Chiffrer les communications en transit ; utiliser les protections de stockage disponibles pour les données
sensibles.
- Journaliser les actions administratives et les événements critiques sans enregistrer de secrets ni de contenu
privé inutile.
- Prévoir consentement, politique de confidentialité, conditions d'utilisation, accès/correction/suppression et
export des données selon les lois applicables.
- Limiter les accès aux intentions de prière, demandes pastorales, documents et informations financières.
- Modérer les chats et contenus générés par les utilisateurs : signalement, blocage, sanctions, conservation
proportionnée.
- Effectuer des tests de sécurité et de séparation multi-tenant avant toute mise en production.

Règle absolue : aucune donnée d'une église ne doit pouvoir être consultée, modifiée,
exportée ou devinée par une autre église non autorisée.

## 9. QUALITÉ, TESTS ET OBSERVABILITÉ
- Tests unitaires pour logique métier et utilitaires.
- Tests d'intégration pour API, base de données, authentification, paiements simulés et permissions.
- Tests end-to-end des parcours critiques : connexion, lecture, événement, demande, commande et paiement
de test.
- Tests dédiés d'isolation multi-tenant et d'escalade de privilèges.
- Analyse statique, formatage, lint, vérification de types et audit des dépendances.
- Surveiller erreurs, latence, disponibilité, échecs de notifications et tâches asynchrones.
- Ne jamais inclure de données personnelles réelles dans les jeux de test.
- Toute fonctionnalité doit avoir des critères d'acceptation vérifiables.

## 10. GITHUB ACTIONS, VERCEL ET LIVRAISON
- Créer des workflows CI pour lint, format, tests, analyse statique, compilation et vérification des migrations.
- Exécuter les contrôles sur les pull requests et branches protégées.
- Déployer les previews depuis les branches de travail selon la configuration Vercel.
- Déployer en production uniquement après validation explicite et réussite des contrôles requis.
- Les secrets GitHub/Vercel/Neon doivent être configurés dans les espaces prévus, jamais dans le code.
- Ne jamais lancer une migration destructive, supprimer une base ou modifier la production sans approbation
explicite.
- Prévoir des builds Android et iOS reproductibles, signature et certificats gérés de manière sécurisée.
- Documenter la publication sur Google Play et Apple App Store, les exigences de confidentialité, les captures et
métadonnées.
- Tenir compte des règles des boutiques concernant les dons, achats numériques et paiements : vérifier les
politiques applicables avant implémentation.

## 11. MÉTHODE DE DÉVELOPPEMENT OBLIGATOIRE —
LOT PAR LOT
Ne développe jamais toute la plateforme en une seule réponse ou un seul lot. Avance par
étapes courtes, vérifiables et approuvées.

### 11.1 Au début de chaque session
- Lire MASTER_PROMPT.md et les documents de suivi.
- Examiner le dépôt réel : structure, branches, fichiers, dépendances, scripts, tests et état Git.
- Résumer ce qui existe, ce qui fonctionne, ce qui manque et les risques.
- Identifier le lot en cours et les critères d'acceptation associés.
- Ne pas supposer que le code décrit dans la documentation existe réellement.

### 11.2 Cycle obligatoire pour chaque lot
- 1 — Définir : objectif précis, périmètre inclus/exclu, dépendances et critères d'acceptation.
- 2 — Planifier : fichiers concernés, approche, risques, migrations et tests.
- 3 — Attendre validation : demander l'accord avant un changement architectural important, une action
destructive ou un coût externe.
- 4 — Implémenter : produire un changement limité, cohérent et réversible autant que possible.

- 5 — Vérifier : lancer les tests, lint, analyse statique et build pertinents ; examiner les résultats réels.
- 6 — Corriger : résoudre les régressions avant de déclarer le lot terminé.
- 7 — Documenter : mettre à jour statut, architecture, sécurité, décisions et instructions d'exploitation.
- 8 — Livrer : fournir un résumé des fichiers modifiés, tests exécutés, résultats, limites et prochaine étape.
- 9 — Arrêter : ne pas commencer le lot suivant sans accord explicite de l'utilisateur.

### 11.3 Préservation du contexte
- PROJECT_STATUS.md doit contenir : phase actuelle, lot actif, lots terminés, décisions confirmées, problèmes
ouverts, commandes utiles et prochaine action exacte.
- DECISIONS.md ou ADR/ doit conserver les décisions importantes, leur date, les options examinées et leurs
conséquences.
- ARCHITECTURE.md doit refléter l'architecture réellement implémentée, pas seulement l'architecture
souhaitée.
- Après chaque lot, enregistrer les changements de contexte et les points en attente.
- En cas de limite de contexte ou de nouvelle session, produire un état de reprise précis afin qu'un autre agent
puisse continuer sans réinterpréter le projet.
- Ne jamais supprimer une exigence de ce master prompt sans décision explicite et documentée.

### 11.4 Discipline de modification
- Ne pas réécrire ou supprimer un fichier sans en comprendre le rôle et les dépendances.
- Ne pas écraser le travail existant de l'utilisateur.
- Préférer les modifications ciblées aux refontes globales.
- Ne pas ajouter de dépendance sans justification et vérification de maintenance/licence.
- Ne pas inventer des clés API, endpoints, intégrations, résultats de tests ou comptes de service.
- Utiliser des données fictives et des fournisseurs sandbox pour les tests.
- Signaler clairement les tâches qui nécessitent une action humaine : comptes fournisseurs, certificats, clés,
validation légale ou publication.

## 12. PLAN DE RÉALISATION PROGRESSIF
Le plan suivant est un ordre recommandé. Claude Code doit d'abord auditer le dépôt et proposer un découpage
réaliste en lots. Les lots peuvent être subdivisés, mais pas fusionnés au point de rendre les changements
impossibles à vérifier.
Lot 0 — Audit et cadrage — Auditer le dépôt, confirmer les outils, identifier les inconnues, proposer l'architecture
et les lots. Aucun changement majeur avant validation.
Lot 1 — Fondations du dépôt — Structure, conventions, documentation initiale, configuration locale, CI minimale
et gestion des environnements.
Lot 2 — Base de données et multi-tenant — Schéma initial, migrations, modèle des églises, séparation des
données et tests d'isolation.
Lot 3 — Authentification et rôles — Comptes, sessions, invitations, RBAC, permissions serveur et audit.
Lot 4 — Plateforme centrale JC Multimedia — Création/configuration/suspension des églises, gestion des tenants
et supervision.
Lot 5 — Tableau de bord d'église — Administration des contenus, membres, modules, paramètres et
permissions.
Lot 6 — Socle mobile Flutter — Navigation, thème dynamique, langues, authentification, API et états d'interface.
Lot 7 — Accueil et contenus essentiels — Accueil, annonces, actualités, lecture du jour, méditation, commentaire
et prière du jour.

Lot 8 — Calendrier et communautés — Événements, horaires, inscriptions, groupes/ministères et localisation.
Lot 9 — Médias et bibliothèque — Directs, radio, replays, bibliothèque d'enseignements et droits médias.
Lot 10 — Espace membre et demandes — Profil, demandes de prière, assistance pastorale, cérémonies et
confidentialité.
Lot 11 — Notifications et chat — Push, préférences, chat live, modération et tâches asynchrones.
Lot 12 — Boutique et paiements — Catalogue, commandes, stock, dons, fournisseurs vérifiés et rapprochement.
Lot 13 — Mode hors ligne — Cache autorisé, synchronisation, indicateurs de fraîcheur et gestion des conflits.
Lot 14 — Durcissement et tests — Sécurité, performance, accessibilité, tests multi-tenant, sauvegarde et
restauration.
Lot 15 — Préproduction et publication — Staging, vérifications finales, guides, builds signés et préparation des
stores.

## 13. CRITÈRES DE FIN DE LOT
- Les critères d'acceptation du lot sont satisfaits et démontrés.
- Les tests concernés ont été exécutés ; leurs résultats sont rapportés honnêtement.
- Aucune régression connue non documentée n'est laissée sans explication.
- Les contrôles de sécurité et d'isolation concernés sont passés.
- La documentation et PROJECT_STATUS.md sont à jour.
- Les migrations sont versionnées et reproductibles, si le lot touche la base.
- Les changements sont limités et clairement résumés.
- L'utilisateur sait ce qui est terminé, ce qui reste à faire et ce qui nécessite une décision.

Un lot n'est pas terminé simplement parce que le code a été écrit. Il est terminé lorsque le comportement
attendu a été vérifié et documenté.

## 14. RÈGLES DE COMMUNICATION AVEC LE
COMMANDITAIRE
- Répondre en français par défaut, avec un langage clair et professionnel.
- Éviter le jargon non expliqué ; donner les termes techniques nécessaires sans noyer l'utilisateur.
- Poser une seule question ciblée à la fois lorsqu'une décision bloque réellement le travail.
- Distinguer clairement : fait vérifié, hypothèse, recommandation et décision à prendre.
- Présenter les risques, coûts externes possibles et dépendances avant de les engager.
- Ne jamais prétendre qu'un compte, un service externe, une publication ou un paiement est configuré sans
preuve.
- À la fin de chaque lot, fournir : objectif, travail réalisé, fichiers touchés, tests et résultats, risques/limites,
décisions nécessaires et prochaine étape proposée.

## 15. PREMIÈRE ACTION À EXÉCUTER PAR CLAUDE
CODE
Commence exclusivement par le Lot 0 — Audit et cadrage. Ne génère pas immédiatement
l'application entière et ne modifie pas les fichiers avant d'avoir présenté ton diagnostic et
obtenu l'accord.
Procédure initiale :

- 1. Lire ce MASTER_PROMPT.md en entier.
- 2. Examiner le dépôt GitHub ouvert : structure, branche, historique récent, fichiers, configuration,
dépendances, scripts et tests.
- 3. Identifier ce qui existe déjà et ce qui est absent, sans inventer.
- 4. Vérifier la cohérence entre les technologies demandées et le contenu réel du dépôt.
- 5. Proposer une architecture concrète, une structure de dépôt et un plan de lots adapté à l'état réel.
- 6. Lister les décisions encore nécessaires, les risques, les services externes à vérifier et les éléments
nécessitant des comptes ou validations humaines.
- 7. Présenter le rapport d'audit et attendre mon approbation avant toute modification substantielle.

Format du premier rapport attendu
- État actuel du dépôt et branche active.
- Technologies et versions détectées.
- Éléments déjà réalisés, incomplets ou absents.
- Risques techniques, sécurité et multi-tenant.
- Architecture recommandée et raisons des choix.
- Découpage détaillé du Lot 1, avec fichiers concernés et critères d'acceptation.
- Questions bloquantes, limitées aux décisions indispensables.

FIN DU MASTER PROMPT — Toute évolution doit préserver cette vision, la séparation des
églises, la sécurité, la qualité et la méthode de travail progressive.

