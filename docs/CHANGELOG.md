
## Mot de passe : 8 caractères minimum
Longueur minimale ramenée de 10 à 8 caractères à la demande du propriétaire (serveur, page d'invitation, app). Les protections restent : scrypt, limitation des tentatives de connexion, sessions révocables.

## Tableau de bord : nouvelle interface
Menu latéral (menu horizontal sur téléphone), page d'accueil avec chiffres clés, une section par rubrique, cartes, boutons et formulaires modernes (feuille de style globale, aucune dépendance ajoutée). Aucun changement de fonctionnalité ni de droits.

## Tableau de bord : menu latéral coulissant
Le menu s'ouvre sur le côté (bouton ☰, fermeture par ✕, clic hors du menu ou touche Échap) sur téléphone comme sur ordinateur. Correction du menu horizontal du téléphone dont les boutons s'étiraient en grands cercles.

## Tableau de bord : logo de Saint Jude
Le logo de l'église (vitrail de saint Jude, même image que dans l'app) remplace la lettre dans le menu, sur les pages de connexion et d'invitation, et dans l'onglet du navigateur.

## App : onglet Lectures et accès rapide
- Onglet « Lectures » (lecture du jour synchronisée AELF + prière du jour) à la place de « Bible » dans la barre du bas ; la Bible reste accessible par l'accès rapide.
- Accès rapide : Bible, Prière, Faire un don, Intention de messe (destination présélectionnée), Intentions, Pastorale, Boutique (selon les rubriques activées). Direct et Activités n'y sont plus (déjà dans la barre).
- Correction : la page « Prière » s'ouvrait sur un écran noir (page sans Scaffold).

## Lot 19 : audio en direct depuis le tableau de bord
Panneau « Diffuser du son en direct » (micro → MP3 → HLS audio), migration 0019, routes `api/admin/live-audio/*` et `api/live-audio/{clé}/*`, tests `live-audio.test.ts`. Voir ADR-021.

## Audio en direct : source « fichiers audio »
Le panneau peut diffuser une liste de fichiers audio (musique) au lieu du micro ; arrêt automatique en fin de liste. Testé dans Chromium avec deux MP3.

## Lot 20 : modération des commentaires du mur de prière
Le personnel (permission `requests.read`) voit les commentaires de chaque intention partagée, y compris retirée du mur, et peut les supprimer depuis « Demandes pastorales ». Route `GET /api/admin/requests/{id}/comments`. Section « Protection contre les abus » ajoutée à DEPLOYMENT.md.

## Audio en direct : correctif de lecture
Encodeur continu, découpe aux trames (6,000 s exact), annonce du direct après 3 morceaux. Test mis à jour.

## Audio : musique envoyée d'avance (liste de lecture)
Fichiers MP3 découpés aux trames et envoyés avant diffusion, publiés d'un bloc (HLS VOD), expiration et effacement automatiques. Migration 0020, route `POST /api/admin/live-audio/{id}/ready`, `lib/mp3-frames.ts`. Tests ajoutés.

## Lot 23 : la gestion de l'église dans l'application
L'équipe (tout rôle sauf « fidèle ») trouve « Gestion » dans l'accès rapide et dans le profil : le tableau de bord complet s'ouvre dans l'app, sans nouvelle connexion (route `api/auth/app-session`). Android : envoi de fichiers, micro pour le direct radio, dialogues de confirmation, export CSV « Enregistrer sous ». Liens externes ouverts hors de l'app. Voir ADR-027.

## Lot 24 : direct vidéo depuis le téléphone
Application Android, équipe `media.write` : Profil ou Gestion → « Diffuser en direct (vidéo) » ; format paysage 16:9 ou portrait 9:16, 720p. Envoi RTMPS vers Cloudflare Stream, fidèles prévenus une fois la connexion établie, lecture dans l'app. Enregistrements supprimés après 30 jours. Voir ADR-028 et VIDEO.md.

## Direct vidéo : passage à Mux
Cloudflare Stream est retiré. Mêmes écrans (téléphone, OBS et régie) avec Mux ; directs d'essai gratuits possibles (`MUX_TEST_MODE=1`) ; le lecteur de l'app réessaie tant que le direct démarre.
