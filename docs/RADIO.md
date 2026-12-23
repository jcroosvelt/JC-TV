# La radio de l'église — comment ça marche (version simple)

## Lecteur (pause, reprise)

Le tableau de bord affiche un vrai lecteur : morceau à l'antenne, barre de progression, pause/reprise, suivant, répétition, arrêt, puis « À suivre ». La pause fige l'horloge de la radio côté serveur (`paused_at`, fonction SQL `eff_now`, migration 0025) ; à la reprise, la suite est décalée de la durée de la pause. Une pause oubliée plus de 30 minutes ferme la radio. Les auditeurs finissent leur réserve de quelques secondes puis attendent. 
**Curseur de position** : on se place à n'importe quel endroit du morceau à l'antenne. Seul ce qui n'a jamais été annoncé aux auditeurs peut changer, donc le saut s'entend après leur petite réserve (10 à 25 s). Avancer coupe des segments (~10 s chacun, donc précision d'environ 10 s) ; reculer recopie les segments déjà lus (colonnes `pos_ms` = position dans le morceau d'origine, `splice` = segment recopié, migration 0026). Limites assumées : un passage coupé en avançant ne peut plus être rejoué (on se place sur le plus proche passage disponible après) ; les segments d'un morceau terminé sont effacés après 90 s ; **pendant une répétition, le premier passage d'un morceau d'origine ne peut être ni avancé ni reculé** (ses répétitions en dépendent, le serveur répond 409) ; de même, « Passer au suivant » sur ce premier passage raccourcit aussi les répétitions suivantes de ce morceau.

**Ordre de la file** : on déplace les morceaux d'origine en attente (↑ ↓ ou glisser-déposer, `POST /reorder`). Le morceau à l'antenne et ceux qui vont passer dans moins de ~12 s ne bougent pas ; les copies de répétition à venir sont retirées puis refaites dans le nouvel ordre. Aucun segment n'est perdu ni ajouté.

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

## Radio en file d'attente (« comme une vraie radio »)
Remplace le mode « liste publiée d'un bloc » (VOD) : les morceaux envoyés forment une **file d'attente lue à la suite, en temps réel**.
- **Fonctionnement :** le navigateur découpe les MP3 aux limites de trames (sans réencoder) et les envoie très vite ; le serveur donne à chaque segment une heure de passage (`air_at`) : le premier morceau passe tout de suite (antidaté de 18 s pour que les auditeurs aient 3 segments d'avance), les suivants **à la fin du précédent**. La liste HLS publique n'annonce que les segments déjà passés (fenêtre glissante de 6, `MEDIA-SEQUENCE`, `DISCONTINUITY` et `DISCONTINUITY-SEQUENCE` entre morceaux). Un fidèle qui ouvre la radio entend **ce qui passe à ce moment** (plus « chacun depuis le début »).
- **Ajout à tout moment :** pendant la lecture, « Ajouter à la file » met d'autres morceaux à la suite ; ils jouent dès que le précédent est terminé. « Retirer » enlève un morceau pas encore à l'antenne (les suivants avancent) ; le morceau en cours ne peut pas être retiré (seulement « Arrêter la radio »).
- **File vide = tout s'arrête :** 20 s après la fin du dernier morceau, la radio passe en fin de liste (ENDLIST), disparaît de l'app et le son restant est effacé. On peut ensuite remettre en ligne.
- **Effacement :** un morceau terminé depuis 90 s est supprimé de la base ; il ne reste que le morceau en cours et la suite. 60 Mo, 4000 segments et 10 morceaux au plus *stockés à la fois*. Rien dans GitHub.
- **Formats :** MP3 MPEG-1 couche 3 ; autre format → repli sur la diffusion en direct (encodage en temps réel). Migration 0023 (`air_at`, `track_title`, `disc_dropped`).
- **Vérifié :** tests serveur (heures de passage contiguës, ajout pendant la lecture, retrait + recollage, fin automatique, purge, séquence de discontinuité, lecture ffprobe à travers un changement de morceau). **Non vérifié sur un téléphone réel** ; le lecteur de l'app (reprise automatique) est inchangé.
- **Limite honnête :** un morceau de moins de ~18 s mis en ligne sur une radio vide peut être déjà passé quand l'auditeur arrive (antidatage).

## Lecteur : répétition et « passer au suivant » (migration 0024)
Dans le tableau de bord, la radio à l'antenne a un menu **Répéter** (Non · Le morceau à l'antenne · Toute la liste) et un bouton **Passer au morceau suivant**.
- **Boucle** : tant que la répétition est active, le serveur recopie les morceaux à répéter à la suite de la file pour garder ~45 s d'avance (`recycleLoops`, appelé à chaque lecture de la liste HLS et de l'état). Les morceaux envoyés par l'administrateur restent en base tant que la boucle est active (les copies passées sont effacées comme avant) ; la radio ne s'arrête pas seule. « Non » retire les copies pas encore à l'antenne. Les copies ne comptent pas dans les plafonds (60 Mo, 10 morceaux) : seuls les originaux comptent.
- **« Le morceau à l'antenne »** répète celui qui passe à l'antenne quand la file arrive à sa fin (avec un seul morceau, il tourne en boucle).
- **Passer au suivant** : coupe la partie du morceau en cours qui n'a jamais été annoncée aux auditeurs (marge 3 s) et recolle le suivant. Les auditeurs ont ~15-25 s de décalage : le changement s'entend avec ce délai. Sans morceau derrière (ni boucle), le serveur répond qu'il n'y a pas de suivant.
- **Pas fait** (honnêtement) : pause/reprise, curseur de position, réorganisation de la file, retrait d'un morceau d'origine déjà passé (arrêter la radio et recommencer).
- Un envoi de morceaux en cours suspend la recopie (sauf si l'antenne allait se vider) ; le tableau de bord relit l'état juste avant d'envoyer.
