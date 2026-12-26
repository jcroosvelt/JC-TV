# Vidéo : téléverser une vidéo et émettre en direct (Lot 9B — architecture)

**État : lien YouTube livré et testé ; direct vidéo par Mux codé (téléphone, OBS, régie) mais jamais essayé contre un vrai compte.** Le code est dans `apps/admin/src/lib/video-providers.ts` (`MuxProvider`, écrit d'après le SDK officiel `@mux/mux-node` 15.5.1). Voir ADR-029.

## Trois façons de diffuser un direct
| Source | État | Ce qu'il faut |
|---|---|---|
| **Lien YouTube** (direct ou replay) | Livré : « Nouveau média » accepte watch, youtu.be, /live/, /embed/, /shorts/ ; lu dans le lecteur YouTube intégré. | Rien. |
| **Téléphone** (application Android) | Profil → « Diffuser en direct (vidéo) » (permission `media.write`), 16:9 ou 9:16, 720p, RTMPS. | Compte Mux + variables Vercel. |
| **OBS / régie** (ATEM, vMix, encodeur) | Tableau de bord → « Direct vidéo : OBS et régie vidéo » : serveur RTMPS et clé. Une régie HDMI seulement passe par un encodeur HDMI → RTMP. | Idem. |

## Activer Mux (action du propriétaire)
1. Créer le compte sur mux.com, ajouter un moyen de paiement et fixer un budget ; vérifier les tarifs sur mux.com/pricing.
2. Créer un jeton d'accès (Settings → Access Tokens) avec les droits **Mux Video : Read et Write**. Jamais dans le chat ni dans le dépôt.
3. Variables Vercel (Production) : `MUX_TOKEN_ID`, `MUX_TOKEN_SECRET`, puis redéployer.
4. Essai gratuit possible : `MUX_TEST_MODE=1` crée des directs d'essai (filigrane Mux, 5 minutes au plus). Retirer la variable ensuite.

## Fonctionnement
Créer une entrée → direct « brouillon » → « Passer en direct » (automatique depuis le téléphone) → « Terminer » → « Supprimer ». La clé d'émission est relue chez Mux, jamais stockée chez nous. Une coupure de moins de 60 s ne termine pas le direct ; un direct est coupé après 6 h.
**Enregistrements** : Mux ne les supprime pas lui-même ; la tâche quotidienne (`lib/jobs.ts`) supprime ceux des directs de cette église âgés de plus de 30 jours (marque `passthrough`). Les autres vidéos du compte ne sont pas touchées.

## Non vérifié
Aucun appel réel à Mux (pas de compte, et mux.com n'est pas joignable depuis l'environnement de travail) ; l'adresse d'émission `rtmps://global-live.mux.com:443/app` vient d'un article de Mux ; aucun envoi depuis un téléphone. L'envoi de fichiers vidéo (replay) n'a pas encore d'écran.

## Fin automatique d'un direct YouTube (migration 0024)
- **Dans l'app** : quand le lecteur YouTube annonce la fin du flux, l'app remplace le lecteur par « Le direct est terminé » et recharge la liste ; l'onglet Direct se met aussi à jour tout seul chaque minute.
- **Sur le serveur** : à l'ouverture de la liste des médias (au plus une vérification par minute et par direct) et à la tâche quotidienne, le serveur lit la page YouTube de chaque direct « en cours » (`lib/youtube-live.ts`) ; il le passe en « terminé » après **trois constats de fin d'affilée** (page indiquant `isLiveNow:false` avec une heure de fin). Une page illisible, un refus de YouTube, un direct « à venir » ou une panne réseau ne ferment jamais un direct. Remettre le direct « en cours » dans le tableau de bord remet le compteur à zéro.
- **Non vérifié** : le format de la page YouTube n'a pas pu être lu depuis cet environnement (hôte non autorisé) ; le code est testé avec des pages d'exemple. Si YouTube change sa page, seule la fermeture automatique côté serveur cesse de fonctionner (la détection dans l'app et la fermeture manuelle restent). Le direct du tableau de bord (OBS, Cloudflare) n'est pas concerné.

