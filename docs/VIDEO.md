# Vidéo : téléverser une vidéo et émettre en direct (Lot 9B — architecture)

**État : architecture préparée, rien n'est branché.** Aucun compte fournisseur n'a été créé (décision du propriétaire). Le code `apps/admin/src/lib/video-providers.ts` définit le contrat et contient un faux fournisseur testé ; l'écran d'envoi et la base de données seront ajoutés quand le compte existera.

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
