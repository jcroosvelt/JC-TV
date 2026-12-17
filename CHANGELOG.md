# Changelog

## [Non publié]
### Ajouté
- Lot 10 : profil, changement de mot de passe, gestion des sessions, export de ses données, demande de suppression traitée par la gestion des membres (anonymisation si plus aucune église), intentions de prière et demandes pastorales confidentielles (permission requests.read, audit de chaque consultation, conservation limitée 365 / 180 jours), mur de prière anonyme sur consentement + validation ; migration 0007 ; tableau de bord et app mobile ; 25 tests.
- Lot 9A : médias (direct, radio, enseignement/replay) avec droits d'usage obligatoires et adresses https uniquement, aucune clé de diffusion en base ; migration 0006 ; API /api/media ; tableau de bord (création, publication, passage en direct / fin de direct) ; onglet Direct de l'app avec lecteur audio/vidéo natif (video_player) ; 12 tests ; APK 31,6 Mo.
- Lot 8 : événements (brouillon/publié/annulé, lieu, capacité, inscriptions ouvertes/fermées, liste des inscrits tracée dans l'audit) et groupes/ministères ; migration 0005 ; API /api/events, /api/events/:id/register, /api/groups ; formulaires du tableau de bord ; écran mobile Activités ; 17 tests.
- Base Neon de production `jc-tv` (migrations appliquées, sans donnée de démonstration) et script `create-church` pour créer une vraie église.
- Bible : canon protestant (66 livres) en plus du catholique (73), plusieurs traductions par application avec sélecteur, champ `"bibles"` dans church.json, validation et copie par build-church-app.sh ; correction du chargement sur plateformes sans isolat (web) ; ADR-010.
- Bible embarquée (infrastructure) : format JSON, validateur (licence/source obligatoires, canon catholique 73 livres), lecteur mobile (livres, chapitres, versets, recherche sans accent, licence affichée), module « bible » ; docs/BIBLE.md.
- Lot 7 : lecture du jour (traduction et source obligatoires), méditation, commentaire attribué, prière du jour, planifiés par date selon le fuseau de l'église ; migration 0004 ; API /api/daily et /api/admin/daily ; formulaire tableau de bord ; écrans mobiles avec navigation par jour ; CI Flutter.
- APK ~30 Mo (ADR-009).
- Lot 6 : application Flutter (thème dynamique, langues fr/ht/en, navigation filtrée par modules, connexion, annonces, cache de configuration hors ligne), identité Android par église, scripts build-church-app.sh et new-church-keystore.sh, dossier churches/ ; 22 tests ; ADR-007 et ADR-008.
- Lot 5 : route publique /api/config, réglages de l'église (thème, langues, modules, contact), annonces (brouillon/publié/archivé), tableau de bord web (connexion, annonces, réglages) ; migration 0003 ; 12 tests.
- Lot 3 : authentification (login, sessions, déconnexion), invitations, permissions serveur, verrouillage anti-force-brute, CSRF, audit ; migration 0002 ; script create-admin ; 17 tests.
- Lot 2 : migration initiale (églises, paramètres, utilisateurs, rôles, permissions, adhésions, audit), RLS forcé, exécuteur de migrations, seed fictif, 7 tests d'isolation.
- Lot 1 : structure du dépôt, documentation initiale, CI minimale, vérification de secrets.
