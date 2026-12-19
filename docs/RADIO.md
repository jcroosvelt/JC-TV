# La radio de l'église — comment ça marche (version simple)

## En une phrase
L'app **écoute** une radio qui existe déjà sur internet ; elle ne fabrique pas la radio. L'église doit donc avoir un « flux radio » (une adresse internet qui diffuse le son en continu).

## Les trois éléments
1. **La source du son** : un ordinateur ou un téléphone de l'église avec un logiciel d'émission (par exemple BUTT ou Mixxx, gratuits), ou un enregistrement qui tourne en boucle.
2. **Le serveur radio** : un service qui reçoit ce son et le rediffuse à tout le monde (Icecast, Shoutcast, AzuraCast, ou un service d'hébergement de radio en ligne). C'est lui qui donne l'adresse du flux, de la forme `https://…/stream` (MP3 ou AAC). Ce service est externe à l'app et peut être payant : **tarifs non vérifiés**, à comparer avant de choisir.
3. **L'app et le tableau de bord** (ce que nous avons construit) : l'administrateur colle l'adresse du flux, l'app la joue.

## Ce que fait l'administrateur (une seule fois)
Tableau de bord → **Direct, radio et médias** → ajouter un média de type **radio** → un titre (ex. « Radio Saint Jude »), l'adresse du flux en `https://`, publier. C'est tout : le bouton radio de l'accueil se met à jour tout seul.

## Ce que voit le fidèle
- Sur l'accueil, une carte **Radio** avec un bouton lecture/pause. Tant qu'aucune radio n'est publiée, la carte affiche « Bientôt disponible ».
- Le son continue **écran verrouillé** et quand l'app est en arrière-plan, avec les commandes dans la notification Android.
- Une barre de lecture reste visible sur tous les onglets tant que la radio joue ou est en pause. La radio s'arrête à la déconnexion.

## Limites honnêtes
- Si le serveur radio est arrêté, l'app ne peut rien jouer : le problème est alors chez le serveur, pas dans l'app.
- La radio consomme des données mobiles (environ 30 à 60 Mo par heure selon la qualité du flux).
- **Pas encore vérifié sur un vrai téléphone** : service d'arrière-plan, notification, reprise après un appel ou une coupure réseau. Les tests automatiques utilisent un faux lecteur.
- Seules les adresses `https://` sont acceptées (sécurité).

## Diffuser en direct depuis le tableau de bord (sans Cloudflare)
Onglet **Médias → Diffuser du son en direct** : titre, choix du micro, « Démarrer ». Le micro est envoyé par morceaux de 6 s au serveur, qui les publie comme radio. Les fidèles l'écoutent depuis la carte radio de l'accueil avec ~15-25 s de retard. « Terminer la diffusion » la masque. Gardez l'onglet ouvert. Limites : voir ADR-021 (non testé sur téléphone réel).

**Lien YouTube ?** Extraire le son d'une vidéo YouTube pour le rediffuser n'est pas autorisé par les conditions de YouTube et n'est pas implémenté. Possible en règle : intégrer le lecteur YouTube officiel (son + image, au premier plan) ou ouvrir le lien.

**Diffuser de la musique (fichiers audio) :** dans le même panneau, choisir « Fichiers audio » puis un ou plusieurs MP3/audio de votre ordinateur. Ils sont lus l'un après l'autre à vitesse normale (vous ne les entendez pas sur l'ordinateur) et la diffusion s'arrête à la fin de la liste. Ne diffuser que de la musique dont l'église détient les droits. Pas de bibliothèque de morceaux enregistrés dans l'app pour l'instant (pas de stockage de fichiers).

**Aucun fichier conservé.** Les fichiers de musique restent sur votre ordinateur : ils ne sont jamais envoyés tels quels ni enregistrés. Seul le flux en petits morceaux passe par le serveur ; ces morceaux sont supprimés de la base 60 secondes après la fin de la diffusion (délai pour les auditeurs en retard). Nettoyage fait à chaque écoute/démarrage, et par la tâche quotidienne en secours.

## Qualité de lecture du direct (correctif)
Constat : la musique saccadait puis s'arrêtait. Causes trouvées et corrigées : (1) chaque morceau de 6 s était encodé séparément, ce qui créait un blanc d'environ 44 ms et une durée réelle (6,087 s) différente de la durée annoncée (6,037 s) à chaque jointure ; (2) le lecteur démarrait avec un seul morceau, donc sans réserve. Maintenant : un seul encodeur pour toute la diffusion, découpe aux limites de trames (250 trames à 48 kHz = 6,000 s exactement, annoncé 6,000 s), et le direct n'est annoncé aux fidèles qu'à partir de 3 morceaux (réserve de départ, environ 18 s d'attente au début). Mesuré avec ffprobe/ffmpeg ; **non vérifié sur un téléphone réel**. Garder l'onglet visible et le micro/fichier actif ; un onglet en arrière-plan peut être ralenti par le navigateur.

Correctif complémentaire (enregistrement d'écran du propriétaire : micro-coupures de 10-50 ms vers 6 s et 12 s, constatées avec l'ancienne version) : capture du son par un **AudioWorklet** (fil audio, non ralenti en arrière-plan) au lieu de l'ancien ScriptProcessor, panneau de diffusion qui **reste actif quand on change d'onglet** du tableau de bord, écran gardé allumé (Wake Lock) quand le navigateur le permet. Mesuré en Chromium (aucun silence aux jointures) ; **non vérifié sur un téléphone réel** : si l'on quitte complètement le navigateur ou si l'écran s'éteint, le navigateur peut suspendre la capture.

## Lecteur de l'app : reprise automatique et diagnostic
Si le flux tombe alors que l'utilisateur voulait écouter (réseau, coupure, erreur du lecteur) ou si le chargement dure plus de 25 s, l'app relance toute seule (délais 1, 2, 4, 8, 15, 30 s, 6 essais maximum), affiche « Reconnexion au direct… », puis s'arrête proprement avec le message d'erreur et le code technique du lecteur (copiable) pour le diagnostic. Un appui de l'utilisateur annule la reprise. Réserve audio augmentée (30 à 60 s en lecture, 4 s avant de démarrer, 10 s après une coupure). Testé avec un faux lecteur et un temps simulé ; **non vérifié sur un téléphone réel**.

## Musique : fichiers envoyés d'avance (mode « liste de lecture »)
Idée du propriétaire : au lieu d'encoder la musique en temps réel dans le navigateur, on envoie les fichiers au serveur **avant** de les diffuser. Dans « Diffuser du son en direct » → source « Fichiers MP3 » : le navigateur découpe chaque MP3 aux limites de trames (sans le réencoder : le son est identique au fichier), envoie les morceaux en quelques secondes (65 s de musique en 0,3 s en local), puis publie. Les fidèles écoutent une liste complète (VOD) : le lecteur de l'app remplit sa mémoire tampon bien à l'avance, la lecture ne dépend plus de l'ordinateur ni de la connexion de l'administrateur (on peut fermer la page).
- **Chacun écoute depuis le début** (ce n'est pas une radio synchronisée).
- **Effacement :** le son est stocké temporairement en base (Neon, plafond 60 Mo par liste). Il est retiré et effacé 60 s après « Retirer et effacer », ou automatiquement à la fin de la musique + 20 minutes. Rien dans GitHub (dépôt = code uniquement ; y mettre de la musique serait aussi un problème de droits).
- **Formats :** MP3 MPEG-1 couche 3 (32/44,1/48 kHz, la grande majorité des fichiers). Autre format : repli sur l'ancienne diffusion en direct (encodage en temps réel). Mesuré : 65 s lues par ffprobe via HLS, 0 silence, y compris au changement de fichier (44,1 puis 48 kHz). **Non vérifié sur un téléphone réel.**
- Migration 0020 (colonnes `mode`, `ready_at`, `expires_at`, `discontinuity`).
Jusqu'à **10 morceaux** par diffusion (vérifié côté navigateur et côté serveur), réordonnables (▲ ▼) et retirables (✕) avant l'envoi. Une seule diffusion à la fois par église.
