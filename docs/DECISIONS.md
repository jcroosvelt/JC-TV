# Décisions (ADR)

## ADR-001 — Une application par église (2026-12-17)
**Décision :** chaque église a sa propre application et sa propre fiche de boutique. Le code est commun (Flutter « flavors », configuration par église).
**Pourquoi :** demande du commanditaire ; simplifie l'isolation des données et l'identité visuelle.
**Conséquences :** les tables métier gardent un `church_id` (MASTER_PROMPT §2.1) pour permettre un hébergement mutualisé plus tard. Chaque église publiée = une fiche App Store/Google Play à gérer.

## ADR-002 — Textes bibliques (2026-12-17)
**Décision :** les traductions sont une source de données interchangeable avec champs `licence` et `source` obligatoires. Seules des traductions du domaine public ou autorisées sont intégrées.
**Pourquoi :** AELF, Bible de Jérusalem et TOB sont protégées ; des versions françaises catholiques du domaine public existent (ex. Crampon 1923, à vérifier). À confirmer au Lot 7.

## ADR-003 — Migrations SQL d'abord (2026-12-17)
**Décision :** migrations en SQL pur (le RLS n'est pas exprimable proprement par un ORM) avec un exécuteur maison à somme de contrôle. Un ORM/constructeur typé (Drizzle) sera ajouté au Lot 3 pour les requêtes de l'API, sans gérer les migrations.
**Pourquoi :** contrôle total du RLS et des contraintes ; pas de dépendance lourde.

## ADR-004 — Authentification maison minimale (2026-12-17)
**Décision :** e-mail + mot de passe (scrypt du module `crypto` de Node, N=2^15), sessions opaques en base (jeton aléatoire 256 bits, seul le hash SHA-256 est stocké), cookie HttpOnly/SameSite=Lax pour le web, jeton Bearer pour le mobile. Inscription **uniquement sur invitation**.
**Pourquoi :** pas de service externe payant ; scrypt est éprouvé et sans dépendance native. Argon2 était proposé : écart signalé, réversible (le format de hash est versionné dans la chaîne stockée).
**Conséquences :** pas encore de récupération de mot de passe ni d'envoi d'e-mail (lot Notifications) ; le jeton d'invitation est renvoyé en clair uniquement hors production.

## ADR-005 — Livraison : APK Android natif hors boutiques + tableau de bord web (2026-12-17)
**Décision :**
- Les fidèles utilisent une **application Android native (APK, Flutter)**, une par église, distribuée **directement par fichier APK** (téléchargement depuis le site de l'église, QR code), sans Google Play ni App Store.
- Chaque église a un **tableau de bord web** (Next.js) pour publier contenus et gérer les directs. Il peut s'installer sur ordinateur comme un logiciel (installation navigateur) ; une enveloppe de bureau (.exe) reste possible plus tard.
- **iOS est reporté** : sans App Store/TestFlight, l'installation directe n'est pas praticable.
- Écarté : PWA comme application des fidèles (refusé par le commanditaire).
**Conséquences :**
- L'APK doit être signé avec une clé propre à JC Multimedia (à conserver précieusement, hors dépôt). Les utilisateurs devront autoriser « sources inconnues ».
- Pas de mise à jour automatique par une boutique : l'app vérifiera une version publiée par le serveur et proposera de télécharger la nouvelle APK.
- Pas de Firebase obligatoire pour les notifications : à étudier (Firebase fonctionne hors Play, mais à vérifier ; alternative : interrogation périodique).
- Diffusion : le tableau de bord pilote des directs via YouTube Live (intégré). Émettre directement depuis le navigateur demanderait un service de streaming dédié (décision au Lot 9).
- Serveur : une instance par église (Vercel + Neon), comme proposé. Voir DEPLOYMENT.

## ADR-006 — Chaque application d'église doit pouvoir aller sur les stores (2026-12-17)
**Décision :** le commanditaire veut que chaque application d'église puisse être publiée sur Google Play et l'App Store, EN PLUS de la distribution directe par APK (ADR-005, qui reste valable comme canal complémentaire). iOS redevient dans le périmètre (Flutter le permet).
**Pourquoi :** accessibilité pour les fidèles et confiance (installation sans « sources inconnues »).
**Conséquences et risques à traiter avant le premier dépôt (rien n'est fait à ce jour) :**
- Google Play exige un paquet **AAB** (et non un APK) signé ; un compte développeur ; une fiche, une politique de confidentialité et la déclaration des données collectées pour CHAQUE application.
- Apple exige un compte Apple Developer (payant) et une revue par application. **Risque de rejet** : les règles d'Apple visent les applications issues d'un même modèle (« template ») ; en pratique, chaque église devra probablement publier **depuis son propre compte développeur** avec un contenu réellement distinct. À vérifier dans les règles en vigueur avant d'engager des frais.
- Dons et paiements : les boutiques ont des règles propres (achats numériques, dons). À vérifier avant le Lot 12 ; peut imposer d'ouvrir les dons dans un navigateur externe.
- Fonctions à prévoir dès maintenant : suppression de compte et des données **depuis l'application**, politique de confidentialité par église, modération des contenus générés par les utilisateurs (chat), identifiant d'application unique par église.
- Notifications push : Firebase/APNs redeviennent utilisables (comptes requis).
- Comptes à ouvrir par le commanditaire ou par chaque église : Google Play Console, Apple Developer. Je ne peux pas les créer.

## ADR-007 — Direct depuis le tableau de bord : Cloudflare Stream (2026-12-17)
**Décision :** le commanditaire veut émettre la caméra directement depuis le tableau de bord. Fournisseur retenu : **Cloudflare Stream (Live)** (envoi WebRTC depuis le navigateur, lecture HLS, replay enregistré). YouTube Live reste une option gratuite par église.
**Statut :** non commencé (Lot 9B). Aucune intégration réalisée, aucun compte créé. Le Lot 9A fonctionne sans Cloudflare (voir ADR-011).
**À vérifier avant le Lot 9 :** tarifs actuels (facturation à la minute regardée), limites de qualité et de durée, droits d'envoi WebRTC depuis navigateur, accès réseau de l'environnement de développement à Cloudflare (non autorisé aujourd'hui), budget mensuel par église accepté par le commanditaire.

## ADR-008 — Fabrication d'une application par église (2026-12-17)
**Décision :** une seule base de code Flutter. Ce qui change à la compilation est réduit au minimum, décrit dans `churches/<slug>/church.json` : nom affiché, identifiant d'application, adresse du serveur. Tout le reste (thème, langues, rubriques, contenu) est lu au démarrage depuis `/api/config` et se modifie sans recompiler. Le script `scripts/build-church-app.sh` fabrique l'APK (ou l'AAB pour Google Play) et une somme de contrôle.
**Pourquoi :** ajouter une église = un dossier + une entrée en base ; une correction profite à toutes les apps ; pas de « flavors » Gradle à maintenir.
**Conséquences :** une clé de signature **par église** (script fourni, stockée hors dépôt) afin que chaque église puisse posséder sa fiche de boutique (voir ADR-006). Icône et écran de démarrage par église : **non faits** (Lot 6 bis).

## ADR-009 — Taille (~30 Mo) et compatibilité Android (2026-12-17)
**Exigences du commanditaire :** application d'environ 30 Mo, installable sur n'importe quel Android.
**Mesures (APK de démonstration, Flutter 3.50.3) :**
| Variante | Taille |
|---|---|
| Universelle (ARM 32 + ARM 64 + x86_64) | 49,6 Mo |
| **Défaut retenu : ARM 32 + ARM 64** | **29,8 Mo** |
| ARM 64 seul (`ABIS=android-arm64`) | 16,7 Mo |
**Décision :** défaut ARM 32 + 64 bits. Les symboles de débogage sont séparés (`dist/<slug>/symbols`, à conserver pour lire les rapports de plantage). Les bibliothèques d'architectures exclues sont retirées explicitement de l'APK.
**Limites de « n'importe quel Android » (vérifiées) :**
- Version minimale : **Android 7.0 (API 24)**, plancher de Flutter 3.50.3. Android 5 et 6 ne sont pas supportés.
- Appareils x86 (émulateurs PC, quelques Chromebooks/tablettes Intel) non inclus par défaut. `ABIS=android-arm,android-arm64,android-x64` les ajoute pour environ +18 Mo.
- Google Play (AAB) livre à chaque appareil seulement ses propres bibliothèques : téléchargement bien plus léger.
**Non vérifié :** installation réelle sur des appareils physiques de marques différentes (aucun disponible ici).

## ADR-010 — Canons et traductions multiples (2026-12-17)
**Exigence du commanditaire :** une Bible protestante en plus de la catholique.
**Décision :** chaque fichier de Bible déclare son `canon` (`catholic` 73 livres ou `protestant` 66 livres), vérifié par le validateur. Une application peut embarquer plusieurs traductions (choix par église via `"bibles"` dans church.json) ; le lecteur propose un sélecteur dès qu'il y en a plusieurs.
**Conséquence :** chaque Bible réelle ajoute environ 1 à 2 Mo (objectif 30 Mo à re-mesurer). Les textes réels restent à fournir avec licence vérifiée.

## ADR-011 — Lot 9A : catalogue média sans fournisseur imposé (2026-12-17)
**Décision :** le Lot 9 est scindé. **9A (livré)** : catalogue de médias (direct, radio, enseignement/replay) où l'église fournit une **adresse de lecture https** (flux HLS ou fichier mp4/mp3, par exemple celle d'un service comme Cloudflare Stream) ; lecture native dans l'app (`video_player`, ExoPlayer sur Android). **9B (non commencé)** : émission de la caméra depuis le navigateur via Cloudflare Stream (ADR-007).
**Règles :** les droits d'usage sont obligatoires (texte libre, affiché dans l'app) ; seules les adresses `https://` sont acceptées ; aucune clé de diffusion (RTMP/WHIP) n'est stockée ni exposée (testé) ; le direct a un état planifié / en cours / terminé géré depuis le tableau de bord ; permission `media.write` (rôles administrateur et responsable média).
**Limites connues :** pas de lecture de liens YouTube/Facebook (leur lecteur intégré n'est pas du flux brut) ; pas de lecture en arrière-plan ni de sous-titres ; l'état « en direct » est basculé à la main (pas de détection automatique avant 9B) ; non testé sur appareil réel ni avec un vrai flux.
**Taille :** le lecteur ajoute environ 1,7 Mo (APK de démonstration : 31,6 Mo contre 29,9). Permissions ajoutées par la bibliothèque : ACCESS_NETWORK_STATE et WAKE_LOCK.

## ADR-012 — Lot 11 : notifications, chat modéré et tâches planifiées (2026-12-18)
**Notifications.** Les campagnes (texte public ≤ 240 caractères, catégorie, public tous / inscrits à un événement / langue) alimentent TOUJOURS une boîte de réception dans l'app. Le push téléphone passe par une interface `PushProvider` ; l'implémentation fournie est **Firebase Cloud Messaging v1**, activée seulement si l'église fournit `FCM_SERVICE_ACCOUNT_JSON` côté serveur. Sans fournisseur, rien n'est simulé : la campagne est marquée envoyée avec `pushStatus: "no_provider"` et 0 destinataire push. La charge utile ne contient que le titre, le texte public, la catégorie et l'id de campagne — jamais d'intention de prière ni de demande pastorale. Jetons invalides révoqués automatiquement ; journal d'envoi par appareil (conservé 90 jours) ; préférences et désabonnement par catégorie.
**Chat.** Sondage régulier (4 s) plutôt que WebSocket : Vercel est sans état ; le curseur a la précision de la microseconde. Ouvert uniquement pendant un direct publié « en cours ». Un message toutes les 2 s, 500 caractères, texte brut. Signalement (un par membre et message), blocage entre membres, masquage et sanctions (lecture seule ou bannissement, durée ou illimité, révocables) par `moderation.write`, tout tracé. Messages conservés 30 jours (sauf signalement ouvert).
**Tâches planifiées.** `GET|POST /api/jobs/run`, protégé par `CRON_SECRET` (≥ 16 caractères, comparaison en temps constant) ; `vercel.json` programme un passage quotidien. Il envoie les campagnes programmées échues et purge demandes expirées, chat et journal d'envoi. Le plan gratuit Vercel limite les crons à une exécution par jour : les envois programmés peuvent donc partir avec jusqu'à 24 h de retard ; l'envoi immédiat n'en dépend pas. Une fréquence plus élevée exige un plan payant ou un déclencheur externe appelant la même route.
**Non fait / reporté :** push iOS (APNs), enregistrement du jeton FCM par l'app (nécessite le plugin Firebase et le fichier de configuration propre à chaque église, avec un surcoût de taille d'APK), rappels automatiques d'événements, chat en temps réel (SSE/WebSocket), rapports de modération agrégés.
**Non vérifié :** l'envoi FCM réel (testé uniquement contre un `fetch` simulé : forme de la requête et gestion des erreurs) et la tâche planifiée sur un vrai déploiement Vercel.

## ADR-013 — Inscription libre des fidèles (2026-12-18)
**Exigence du commanditaire :** les fidèles doivent pouvoir créer leur compte eux-mêmes.
**Décision :** `POST /api/auth/register` (écran « Créer un compte » dans l'app), ouvert par défaut, désactivable par l'administrateur (`registrationOpen`, réglages du tableau de bord). Le rôle attribué est toujours « membre » (aucune permission). Nom, e-mail, mot de passe de 8 caractères minimum et acceptation de la politique de confidentialité / des conditions (enregistrée dans `consent_records`) sont obligatoires. Un compte existant n'est jamais écrasé ni révélé (même refus dans tous les cas) ; un compte d'une autre église ne peut rejoindre qu'avec son propre mot de passe. Frein global : 30 inscriptions par heure et par église.
**Limites connues :** pas de vérification de l'e-mail (aucun envoi d'e-mails pour l'instant) : quelqu'un peut créer un compte avec l'adresse d'un tiers, sans privilège ; pas de réinitialisation du mot de passe oublié ; pas de limitation par adresse IP. À traiter avec un lot e-mail. Les textes de la politique de confidentialité et des conditions d'utilisation restent à rédiger/valider par l'église (l'app affiche seulement la case d'acceptation).

## ADR-014 — Refonte visuelle de l'app (2026-12-18)
**Demande :** un rendu plus professionnel, inspiré (pas copié) de maquettes d'applications modernes et d'une barre de navigation animée.
**Décision :** système visuel propre à l'app, dérivé de la couleur de l'église : fond blanc teinté, cartes très arrondies à bordure fine, tuiles pastel dont les teintes sont calculées à partir des couleurs de l'église (`ui/palette.dart`), dégradé d'accent, barre de navigation « vague » (`ui/curved_nav_bar.dart`) où la découpe glisse sous une bulle qui porte l'onglet actif. Accueil recomposé pour l'usage d'une paroisse : salutation, bandeau « en direct maintenant », accès rapides, prochain rendez-vous (pastille de date), lecture du jour, annonces avec liseré d'accent. Couleurs par défaut : indigo `#4338CA` et or `#D9A441` ; l'église les change depuis le tableau de bord. Le thème clair utilise la couleur de l'église telle quelle ; le thème sombre reste celui de Material.
**Limites :** pas encore d'icône ni d'écran de démarrage propres à l'église (logo attendu) ; captures faites sur la version web de l'app, jamais sur un téléphone.

## ADR-015 — Lot 12 : boutique, dons et paiements manuels (2026-12-18)
**Décision : aucun fournisseur de paiement en ligne n'est branché.** Les conditions d'éligibilité, API et frais de MonCash, NatCash, PayPal ou carte dans le pays visé n'ont pas été vérifiés (le cahier des charges exige de le faire fournisseur par fournisseur) ; rien n'est donc inventé. Le Lot 12 livre le socle sûr : **paiement manuel déclaré puis vérifié par une personne**.
**Flux.** La paroisse configure ses moyens de paiement (type, libellé, instructions publiques : numéro à créditer, bénéficiaire…). Le fidèle paie hors application, puis déclare son paiement (moyen + référence de transaction). La commande passe « paiement à vérifier », jamais « payée ». Un titulaire de `payments.verify` (trésorier) confirme ou rejette (motif obligatoire) ; seule la confirmation rend la commande « payée » ou le don « confirmé ». On ne valide pas son propre paiement (séparation des tâches).
**Intégrité.** Montants en centimes entiers, total recalculé côté serveur à partir des prix en base (jamais ceux du client) ; stock décrémenté sous verrou de ligne (deux commandes simultanées sur le dernier exemplaire : une seule passe) et restitué à l'annulation ; une même référence de paiement ne peut être déclarée qu'une fois par moyen (index unique, anti double comptage) ; remboursements manuels tracés (l'argent est rendu hors application) ; `payment_events` en ajout seul, sans UPDATE ni DELETE pour l'application ; aucune suppression possible des dons et transactions.
**Droits.** `shop.write` (catalogue, stock, commandes : administrateur, trésorier), `payments.verify` (moyens de paiement, vérification, remboursement : trésorier), `finance.read` (lecture seule, rapprochement, export CSV). L'administrateur seul ne peut donc pas valider de paiement ; annuler une commande déjà payée exige `payments.verify`.
**Vie privée.** À la suppression d'un compte, commandes et dons sont conservés (obligations comptables) mais détachés de la personne (`user_id` vide, coordonnées et notes effacées) ; ils figurent dans l'export de données personnelles. Aucun numéro de carte ni secret n'est stocké ; l'export CSV neutralise les formules.
**Dons.** Fonds : général, quête, denier de l'Église, intention de messe, construction, œuvres de charité, autre.
**Non fait :** paiement en ligne et webhooks signés (à faire fournisseur par fournisseur après vérification), notifications de changement de statut de commande, reçus fiscaux, images de produits téléversées (URL https seulement), frais de livraison, promotions, panier conservé entre deux sessions, rapprochement automatique avec un relevé bancaire importé (le rapprochement actuel est un état des totaux), activation de `shop`/`donations` pour Saint Jude (à faire une fois les moyens de paiement saisis).

## ADR-016 — Architecture des paiements en ligne, sans fournisseur activé (2026-12-18)
**Demande :** préparer l'architecture. **Décision :** abstraction `PaymentProvider` (comme `PushProvider`), moyen de paiement de type `online` rattaché à un fournisseur, transactions à états `pending / failed / expired` en plus de ceux du Lot 12, journal `provider_webhook_events` (idempotence, rejeu, empreinte du contenu), point d'entrée `POST /api/payments/webhook/<fournisseur>`, expiration planifiée. Migration 0011.
**Règle centrale :** une notification de paiement n'est jamais crue sur parole : signature vérifiée puis état re-vérifié directement chez le fournisseur, montant et devise comparés ; en cas d'écart, examen humain. Le retour du client n'est qu'un affichage.
**Choix :** aucun fournisseur réel (non vérifiés, voir `docs/PAYMENTS.md`) ; un faux fournisseur n'existe que dans les tests ; le client ne fournit jamais l'adresse de retour (pas de redirection ouverte) ; une transaction confirmée par un fournisseur n'a pas de `verified_by` (confirmation automatique, tracée par l'événement `provider_confirmed`).
**Limites :** pas encore d'écran « Payer en ligne » dans l'app ; pas de limitation de débit sur l'adresse de notification (la signature et la re-vérification protègent l'état, mais pas contre un afflux de requêtes) ; aucun test contre un vrai bac à sable.

## ADR-017 — Mode hors ligne : cache lecture seule, aucune action différée (2026-12-18)
**Décision.** L'app garde sur le téléphone, dans le stockage sécurisé chiffré de l'appareil (`flutter_secure_storage`), une copie datée des rubriques suivantes : lecture et prière du jour (7 dernières dates consultées), annonces, événements, médias. À chaque échec réseau, la rubrique est restaurée depuis cette copie et un bandeau indique « Hors ligne — données du JJ/MM/AAAA à HH:MM ». Au-delà de 72 h, le bandeau ajoute que les informations peuvent être périmées ; au-delà de 30 jours, la copie n'est plus utilisée.
**Ce qui n'est jamais mis en cache ni rejoué hors ligne.** Paiements, commandes, dons, messages du chat, demandes pastorales et intentions de prière, profil, inscriptions aux événements : tout exige le réseau et la confirmation du serveur ; rien n'est mis en file d'attente pour être envoyé plus tard, car afficher « fait » une action que le serveur n'a pas acceptée serait faux (stock, paiement, doublons). Le bouton d'inscription est désactivé hors ligne et l'état personnel « inscrit » n'est pas copié (il pourrait être périmé).
**Précautions.** Un direct en cache n'est jamais présenté comme en cours (seuls les directs terminés et les contenus à la demande restent) ; le cache est vidé à la déconnexion (le contenu dépend du compte et de ses droits) ; un cache illisible ou d'une version inconnue est ignoré ; une erreur d'écriture du cache ne casse jamais un écran.
**Conflits de synchronisation.** Sans écriture hors ligne, il n'y a pas de conflit possible : le serveur reste la seule source de vérité et la prochaine actualisation remplace la copie.
**Limites connues.** Les vidéos et radios ne sont pas téléchargées (seules les listes le sont) ; les groupes ne sont pas mis en cache ; l'essai sur appareil réel en mode avion n'a pas été fait ; la Bible est déjà embarquée dans l'APK et fonctionne sans réseau.

## ADR-018 — Radio en arrière-plan (2026-12-18)
**Décision.** Les médias de type radio sont lus par `just_audio` + `just_audio_background` (service Android de premier plan de type « média », notification avec commandes, écran verrouillé), derrière une interface `RadioBackend` remplaçable dans les tests. Un seul flux à la fois, partagé : bouton radio de l'accueil (lance directement le premier flux publié), bouton dans l'onglet Direct et barre de lecture visible sur tous les onglets tant qu'une radio est en cours ou en pause. Les directs vidéo et les enseignements gardent le lecteur `video_player`. Arrêt de la radio à la déconnexion.
**Sécurité.** Seules les adresses https sont envoyées au lecteur (comme côté serveur). Aucune clé de diffusion dans l'app.
**Coût.** APK 32,9 Mo (31,6 avant les lots 12–13 ; +1,3 Mo pour `url_launcher`, `just_audio` et le service). La cible d'environ 30 Mo est dépassée de 2,9 Mo ; une réduction (images, polices, ABI séparées) est à traiter au Lot 14.
**Non vérifié.** Lecture réelle sur téléphone (service de premier plan, notification, reprise après appel ou coupure réseau) : les tests utilisent un faux moteur. À essayer sur un Android réel avant publication. Android 14+ exige l'autorisation de service de premier plan « média », déclarée dans le manifeste ; Android 13+ demande aussi l'autorisation de notifications pour afficher les commandes (non demandée par l'app à ce jour : à ajouter avec les notifications push).


## ADR-019 — Vidéo téléversée et direct caméra : architecture (2026-12-19)
**Décision.** Un contrat `VideoProvider` (envoi direct navigateur → fournisseur, état/HLS, suppression, entrée de direct) avec un faux fournisseur pour les tests et un adaptateur Cloudflare Stream **non vérifié**. Le fichier ne transite jamais par Vercel ; aucune clé n'est exposée aux navigateurs ni à l'app ; fonction désactivée sans configuration. Détails : docs/VIDEO.md.
**Non fait.** Compte fournisseur, tarifs vérifiés, budget, migration, routes et écran d'envoi : en attente de la décision du propriétaire.

## ADR-020 — Mot de passe oublié sans e-mail (2026-12-19)
**Décision.** Tant qu'aucun fournisseur d'e-mails n'est choisi : le fidèle envoie une demande depuis l'app (réponse identique que le compte existe ou non), l'administrateur (`members.manage`) génère un lien à usage unique valable 24 h et le lui transmet par un autre canal. Le jeton n'est stocké que sous forme d'empreinte SHA-256 ; le lien utilise le fragment `#token=` ; la réinitialisation ferme toutes les sessions et lève le verrouillage. Garde-fous : jamais pour soi-même, jamais pour un compte ayant plus de droits que l'administrateur qui génère le lien. Limites : 3 demandes par heure et par e-mail, 10 par heure et par IP.
**Risque accepté.** L'administrateur doit s'assurer de l'identité de la personne avant d'envoyer le lien (ingénierie sociale).

## ADR-021 — Audio en direct maison, sans fournisseur externe (2026-12-19)
**Décision.** Le navigateur de l'administrateur capte le micro, l'encode en MP3 (segments de ~6 s, lamejs) et les envoie à `/api/admin/live-audio/{id}/segment`. Le serveur les stocke brièvement (table `live_audio_segments`, purgée au-delà de 20 segments) et les republie en HLS « audio seul » (`/api/live-audio/{clé}/index.m3u8`). La diffusion crée une radio publiée ; l'app la joue avec le lecteur radio existant. Fin automatique après 2 min sans son.
**Limites.** Délai d'écoute ~15-25 s ; adresse publique protégée seulement par une clé secrète dans l'URL ; onglet à garder ouvert ; charge Vercel/Neon et bande passante non mesurées (cache CDN prévu) ; pas de compteur d'auditeurs ; aucune vidéo.
**Non vérifié.** Lecture sur un vrai téléphone (ExoPlayer), vrai micro, longue durée.

**Complément ADR-021 (rétention).** Demande du propriétaire : rien ne doit rester une fois la lecture finie. Les segments sont supprimés `GRACE_SECONDS` = 60 s après la fin (nettoyage paresseux + tâche quotidienne). Seules des métadonnées (début/fin, titre) restent, supprimées après 1 jour.

**Complément ADR-021 (musique envoyée d'avance).** Pour la musique, mode « liste de lecture » : découpe côté navigateur aux limites de trames MP3 (aucun réencodage), envoi rapide, publication d'un bloc en HLS VOD, expiration automatique, effacement. Raison : lecture plus fluide que l'encodage temps réel. Refusé : GitHub comme stockage (dépôt public de code, droits d'auteur de la musique, jeton d'écriture à exposer).

## ADR-022 — Radio en file d'attente à antenne synchronisée
**Contexte :** la liste publiée d'un bloc (VOD) faisait écouter chaque fidèle depuis le début ; l'église veut une vraie radio : morceaux à la suite, ajout à tout moment, arrêt quand tout est joué.
**Décision :** playlist HLS « live » calculée côté serveur à partir d'heures de passage (`air_at`) ; fenêtre glissante ; file vide pendant 20 s = fin ; morceaux joués purgés après 90 s. Pas de nouveau service externe (Vercel + Neon).
**Conséquences :** l'horloge du serveur fait foi ; l'ordre d'écoute est le même pour tous ; retrait d'un morceau en attente = renumérotation des suivants (jamais annoncés). Limite : stockage temporaire en base (60 Mo à la fois).

## ADR-023 — Notifications de l'application web par Web Push (VAPID), sans Firebase
**Contexte :** l'application web (PWA) doit envoyer des notifications comme l'app Android, sans compte tiers à créer.
**Décision :** protocole Web Push standard avec clés VAPID propres à l'église (variables Vercel), bibliothèque `web-push` ; abonnement stocké comme un appareil `web` (jeton = abonnement JSON canonique) ; aiguillage FCM / Web Push d'après la forme du jeton (`routedProvider`) ; service worker limité à `/app/`, sans cache.
**Conséquences :** adresses d'envoi limitées aux services des navigateurs (anti-SSRF) ; iOS exige l'installation sur l'écran d'accueil (≥ 16.4) ; chaque église génère ses clés (`scripts/vapid-keys.mjs`). Non vérifié sur de vrais appareils.

## ADR-024 — Répétition de la radio par recopie côté serveur
**Contexte :** l'administrateur veut un vrai lecteur (boucle d'un fichier ou de la liste) alors que les morceaux joués sont effacés (rien ne doit rester).
**Décision :** colonne `loop_mode` ; en boucle, les originaux sont gardés et le serveur recopie les segments à la suite de la file (`loop_src` marque les copies) pour garder 45 s d'avance ; « passer au suivant » supprime la partie non annoncée du morceau et recolle la file.
**Conséquences :** la recopie se déclenche à la lecture de la liste (pas de tâche de fond sur Vercel) ; en boucle, le son reste en base jusqu'à l'arrêt ; pas de pause ni de réorganisation.

## ADR-024 — Notifications automatiques
**Décision :** cinq envois automatiques (radio à l'antenne, direct vidéo, rappel la veille d'un événement, état d'une commande, réponse à une demande pastorale), activés par défaut, chacun coupable dans le tableau de bord (migration 0028). Ils passent par les campagnes existantes avec une clé anti-doublon ; la radio prévient au plus une fois toutes les 2 heures.
**Vie privée :** commandes et demandes vont à la seule personne concernée (public `user`, catégorie `personal`), sans le contenu de la réponse ; le personnel ne les voit pas dans la liste des campagnes ; elles sont effacées avec le compte.
**Rappels :** envoyés par l'unique tâche quotidienne, déplacée à 13:17 UTC (matin en Haïti). Un événement publié après cette heure pour le lendemain n'a pas de rappel. S'il y a des inscrits, eux seuls sont prévenus.
**Non vérifié :** réception sur un vrai appareil (Web Push : clés VAPID nécessaires ; Android : boîte de réception seulement tant que Firebase n'est pas configuré).

## ADR-025 — Clés des notifications web créées par le serveur
**Décision (demande du propriétaire) :** plus de clés VAPID à générer ni à saisir pour chaque église : le serveur les crée au premier besoin (migration 0029). Remplace la saisie manuelle prévue par l'ADR-023.
**Contrepartie :** la clé privée est dans la base et non plus seulement dans Vercel. Elle est chiffrée (AES-256-GCM) avec une clé dérivée de `CRON_SECRET`, absent de la base : une base volée ne suffit pas pour envoyer des notifications.

## ADR-026 — Notifications Android par Firebase Cloud Messaging
**Décision (choix du propriétaire) :** FCM pour l'APK ; les autres voies sans compte sont trop lentes, gourmandes en batterie ou exigent une deuxième application. Un projet Firebase commun, une application Android par église ; les jetons restent dans la base de chaque église.
**Choix technique :** pas de plugin Gradle google-services : le script de fabrication injecte les quatre valeurs publiques en ressources. Une APK sans configuration se fabrique comme avant, sans l'interrupteur. Le serveur envoie au jeton d'enregistrement (`getToken`, marqué obsolète par le plugin mais toujours pris en charge).
**Non vérifié :** envoi réel et réception sur un appareil.


## ADR-027 — Gestion dans l'application : vue web du tableau de bord
Plutôt que réécrire chaque rubrique en Flutter (deux interfaces à maintenir, donc des écarts), l'app affiche le tableau de bord existant : une vue web sur Android, la même fenêtre dans l'application installée (web). Le jeton de l'app est échangé contre un cookie HttpOnly par `api/auth/app-session`, qui n'accepte que l'en-tête `Authorization` (un autre site ne peut pas l'ajouter à une navigation). La session est celle de l'app, donc le bouton « Quitter » est masqué dans ce mode. La vue ne navigue que sur le serveur de l'église. Les droits restent vérifiés par le serveur à chaque requête.
Limites : nécessite le réseau ; un direct radio lancé depuis le téléphone exige de garder l'écran de gestion ouvert et allumé ; non testé sur un vrai téléphone à ce jour.

## ADR-028 — Direct depuis le téléphone : RTMPS natif, pas WebRTC
Un direct envoyé en WebRTC (WHIP) à Cloudflare Stream ne peut être ni lu en HLS ni enregistré. L'application Android émet donc en RTMPS (bibliothèque `apivideo_live_stream`, StreamPack) : le lecteur HLS existant et les enregistrements fonctionnent. Le format suit l'orientation du téléphone, verrouillée pendant la diffusion. La clé d'émission reste en mémoire. Limites : Android seulement (pas l'iPhone en version web) ; l'application doit rester au premier plan ; bibliothèque non mise à jour depuis 2024.

## ADR-029 — Fournisseur vidéo : Mux remplace Cloudflare Stream
Décision du propriétaire (2026-12-26). Remplace ADR-007 et le choix de fournisseur d'ADR-019 et ADR-028 (l'envoi RTMPS natif reste). Variables `MUX_TOKEN_ID` / `MUX_TOKEN_SECRET`. Qualité « plus » (Mux refuse « basic » en direct), latence « standard », reprise 60 s. La suppression des enregistrements après 30 jours est faite par notre tâche quotidienne. SRT n'est pas proposé.
