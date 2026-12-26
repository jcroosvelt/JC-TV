# Vidéo : téléverser une vidéo et émettre en direct (Lot 9B — architecture)

**État : lien YouTube livré et testé ; entrées de direct OBS/régie (Cloudflare Stream) préparées mais désactivées tant qu'aucun compte n'existe.** Aucun compte fournisseur n'a été créé (décision du propriétaire). Le code `apps/admin/src/lib/video-providers.ts` définit le contrat et contient un faux fournisseur testé ; l'écran d'envoi et la base de données seront ajoutés quand le compte existera.

## Ce que veut le propriétaire
1. **Diffuser une vidéo en l'envoyant simplement depuis le tableau de bord** (pas besoin de lien YouTube ou autre).
2. **Émettre la caméra en direct depuis le tableau de bord** (ADR-007).

## Pourquoi un fournisseur vidéo est nécessaire
Une vidéo doit être convertie en plusieurs qualités (pour la 3G comme pour la 4G) et servie en morceaux (format **HLS**) à de nombreux téléphones en même temps. Vercel ne fait pas cela (limite de taille des envois, pas de transcodage). Il faut un service spécialisé ; Cloudflare Stream est le candidat retenu (ADR-007), **tarifs à vérifier avant décision** (le prix dépend du nombre de minutes stockées et regardées).

## Parcours 1 — Envoyer une vidéo (replay)
1. L'administrateur choisit un fichier dans le tableau de bord et un titre.
2. Notre serveur demande au fournisseur une **adresse d'envoi à usage unique** (`createDirectUpload`). Le fichier part **directement du navigateur vers le fournisseur** : il ne passe pas par Vercel.
3. Le fournisseur convertit la vidéo (quelques minutes). Notre serveur vérifie l'état (`getAsset`) jusqu'à « prêt ».
4. Une entrée « enseignement » est créée automatiquement avec l'adresse HLS ; elle apparaît dans l'app (lecteur `video_player`, déjà en place pour les https/HLS).
5. Supprimer l'entrée supprime aussi la vidéo chez le fournisseur (`deleteAsset`) : pas de coût caché.

## Parcours 2 — Direct depuis le tableau de bord
1. L'administrateur crée un direct : notre serveur demande une **entrée de direct** (`createLiveInput`) → adresse d'émission navigateur (WebRTC/WHIP) et, en secours, adresse RTMPS + clé pour un logiciel (OBS).
2. Le navigateur émet la caméra ; le fournisseur produit le flux HLS ; l'app affiche le direct (bannière « En direct maintenant », déjà prête).
3. À la fin, l'enregistrement automatique peut devenir un replay (parcours 1, étape 4).
La **clé d'émission est un secret** : visible uniquement avec la permission `media.write`, jamais dans les journaux, jamais envoyée à l'app des fidèles.

## Règles de sécurité prévues
- Taille et durée maximales par envoi (`maxDurationSec`), limite d'envois par heure, types de fichiers vidéo uniquement.
- Aucune clé d'API dans le dépôt : variables d'environnement Vercel `VIDEO_PROVIDER=cloudflare`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_STREAM_TOKEN` (droit Stream uniquement), `CLOUDFLARE_STREAM_CUSTOMER_CODE`. Sans elles, la fonction reste désactivée avec un message clair.
- Droits : `media.write`. Journal d'audit pour création et suppression.
- Isolation : chaque église a son propre compte/projet fournisseur (une instance par église).

## Ce qu'il faut du propriétaire pour terminer
1. Décider du fournisseur et du **budget mensuel maximal** après vérification des tarifs.
2. Créer le compte Cloudflare (ou autre) **lui-même** et créer un jeton limité à Stream ; le saisir dans les variables Vercel (jamais dans le chat ni dans le dépôt).
3. Ensuite : migration (colonnes fournisseur sur `media_items`), routes d'envoi et de direct, écran du tableau de bord, essais réels (envoi, direct, lecture sur téléphone).

## Non vérifié
`CloudflareStreamProvider` est écrit d'après la documentation publique et n'a **jamais été exécuté contre un vrai compte** ; ses tests utilisent un faux `fetch` et ne prouvent que la forme des requêtes.


## Trois façons de diffuser un direct (état réel)
| Source | État | Ce qu'il faut |
|---|---|---|
| **Lien YouTube** (direct ou replay) | **Livré** : « Nouveau média » accepte watch, youtu.be, /live/, /embed/, /shorts/ ; le serveur ne garde que l'adresse canonique `watch?v=ID` (identifiant validé) ; l'app l'affiche dans le lecteur YouTube officiel intégré, sans bouton ni mention YouTube (commandes YouTube masquées, lecture/pause et plein écran paysage propres à l'app ; le logo YouTube peut rester visible dans la vidéo : imposé par YouTube). Aucune extraction de flux (interdite par les conditions de YouTube). | Rien. Non vérifié sur téléphone réel (le bac à sable n'accède pas à YouTube). |
| **OBS** | **Architecture prête, désactivée** : onglet Médias → « Direct vidéo : OBS et régie » (migration 0021, `lib/live-inputs.ts`, routes `/api/admin/live-inputs`). Adresse RTMPS + clé relues chez le fournisseur, jamais stockées. | Compte Cloudflare Stream + variables Vercel (ci-dessous). **Gratuit en attendant** : OBS → YouTube Live → coller le lien. |
| **Régie vidéo** (ATEM, vMix, Livestream Studio, encodeur matériel) | Même entrée que OBS : RTMPS, ou **SRT** si la régie le gère (adresse, identifiant de flux, mot de passe affichés). Une régie sans sortie réseau (HDMI seulement) passe par un encodeur HDMI → RTMP. | Idem. |

### Activer Cloudflare Stream (action du propriétaire)
1. Vérifier les tarifs (minutes stockées/diffusées) et fixer un budget maximal.
2. Créer le compte et un jeton limité à « Stream : Edit » (jamais dans le chat ni dans le dépôt).
3. Variables Vercel : `VIDEO_PROVIDER=cloudflare`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_STREAM_TOKEN`, `CLOUDFLARE_STREAM_CUSTOMER_CODE`, puis redéployer.
4. Essai réel : créer une entrée, émettre depuis OBS, vérifier l'image dans l'app, terminer, supprimer l'entrée.

### Flux d'un direct OBS / régie
Créer l'entrée (titre + droits) → un direct « brouillon » est créé dans les médias → « Réglages OBS / régie » affiche serveur et clé (masquée) → démarrer l'émission → « Passer en direct » annonce aux fidèles (bandeau + chat) → « Terminer » → « Supprimer » efface l'entrée chez le fournisseur (plus de coût) et archive le direct. Si l'enregistrement en base échoue après la création chez le fournisseur, l'entrée est supprimée automatiquement (testé).

### Non vérifié
`CloudflareStreamProvider` (dont `getLiveInput` et les champs SRT) est écrit d'après la documentation publique, jamais exécuté contre un vrai compte ; les tests utilisent le faux fournisseur. L'état « en direct » reste déclaré à la main (pas de détection automatique de l'émission).

## Fin automatique d'un direct YouTube (migration 0024)
- **Dans l'app** : quand le lecteur YouTube annonce la fin du flux, l'app remplace le lecteur par « Le direct est terminé » et recharge la liste ; l'onglet Direct se met aussi à jour tout seul chaque minute.
- **Sur le serveur** : à l'ouverture de la liste des médias (au plus une vérification par minute et par direct) et à la tâche quotidienne, le serveur lit la page YouTube de chaque direct « en cours » (`lib/youtube-live.ts`) ; il le passe en « terminé » après **trois constats de fin d'affilée** (page indiquant `isLiveNow:false` avec une heure de fin). Une page illisible, un refus de YouTube, un direct « à venir » ou une panne réseau ne ferment jamais un direct. Remettre le direct « en cours » dans le tableau de bord remet le compteur à zéro.
- **Non vérifié** : le format de la page YouTube n'a pas pu être lu depuis cet environnement (hôte non autorisé) ; le code est testé avec des pages d'exemple. Si YouTube change sa page, seule la fermeture automatique côté serveur cesse de fonctionner (la détection dans l'app et la fermeture manuelle restent). Le direct du tableau de bord (OBS, Cloudflare) n'est pas concerné.

## Direct depuis le téléphone (application Android)
Profil → « Diffuser en direct (vidéo) » (permission `media.write`). Choisir 16:9 ou 9:16, ouvrir la caméra, démarrer. Demande la configuration Cloudflare ci-dessus. Tarifs relevés le 2026-12-26 dans la documentation Cloudflare : 5 $ par mois par tranche de 1 000 minutes stockées (prépayé) et 1 $ pour 1 000 minutes regardées ; exemple : 1 h regardée par 100 personnes = 6 000 minutes = 6 $. **Non vérifié** : aucun envoi réel (pas de compte Cloudflare ni de téléphone dans l'environnement de travail), et le comportement de l'APK publié (réduction du code) reste à essayer.
