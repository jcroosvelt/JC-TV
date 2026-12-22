# Application web installable (PWA) — iPhone et Android

Un seul programme (Flutter Web) sert **toutes** les églises : `apps/admin/public/app`, servi à `https://<serveur de l'église>/app`. Le nom, les couleurs, le logo et les données viennent du serveur de chaque église à l'exécution (`/api/config`, `/logo.jpg`, `/pwa/manifest`) : rien à recompiler pour ajouter une église (il suffit que son serveur Vercel/Neon existe).

## Installer sur iPhone
Safari → ouvrir `https://<serveur de l'église>/app` → bouton Partager → **Sur l'écran d'accueil**. L'icône (logo de l'église) ouvre l'application en plein écran, sans barre Safari. (Chrome et Firefox sur iPhone ne proposent pas l'installation : utiliser Safari.)
Android (Chrome) : menu ⋮ → Installer l'application.

## Fabriquer / mettre à jour
`scripts/build-web-app.sh` (Flutter installé) : valide les Bibles de `bible/`, compile, retire les variantes CanvasKit inutiles (≈ 23 Mo), range le résultat dans `apps/admin/public/app` — **à committer** (Vercel ne compile pas Flutter). `app-shell.html` est servi par `/pwa/index` avec le nom de l'église.

## Sécurité
`/app` et `/pwa` ont leur propre CSP (WebAssembly pour CanvasKit, cadre YouTube) ; tout le reste du serveur garde la CSP stricte (test `headers.test.ts`). L'application web utilise le même jeton Bearer que l'app Android, même origine (pas de CORS).

## Notifications (Web Push) — ADR-023
Profil → « Notifications sur cet appareil » : l'interrupteur demande l'autorisation du navigateur, enregistre l'abonnement (`POST /api/me/devices`, plateforme `web`) et le serveur y envoie chaque campagne (annonces, directs, événements, prière du jour) comme pour l'app Android. Un service worker (`/app/push-sw.js`) affiche la notification et ouvre l'application au toucher ; il ne met rien en cache.
- **À faire par l'église (une fois)** : `node scripts/vapid-keys.mjs`, puis saisir `VAPID_PUBLIC_KEY` et `VAPID_PRIVATE_KEY` dans les variables Vercel (jamais dans le dépôt ; changer de clés désabonne tout le monde) et, si l'adresse de production n'est pas fournie par Vercel, `VAPID_SUBJECT` (`mailto:…`). Sans clés, l'option affiche « pas encore activé par votre église » : rien n'est simulé.
- **iPhone** : uniquement iOS 16.4 ou plus, application **ajoutée à l'écran d'accueil** et ouverte depuis son icône ; l'autorisation se demande par un toucher de l'utilisateur. Dans Safari simple, l'application l'explique.
- **Sécurité** : le serveur n'envoie qu'aux services des navigateurs (Google, Mozilla, Apple, Microsoft ; test `isAllowedPushEndpoint`) ; le contenu est le texte public de la campagne ; un abonnement expiré (404/410) est révoqué.
- **Non vérifié** : aucun envoi réel (pas d'appareil ni d'accès aux services de push depuis cet environnement) ; testés : forme de l'abonnement, chiffrement de la requête par la bibliothèque, aiguillage, révocation, interface (faux navigateur). Les notifications ne remplacent pas celles de l'app Android (Firebase, toujours non configuré).

## Limites honnêtes
- **Vérifié :** chargement et connexion dans Chromium avec l'identité d'un iPhone, aucune erreur réseau ni de console, CSP comprise. **Non vérifié sur un vrai iPhone / Safari.**
- **Radio en arrière-plan : au mieux, non garanti.** L'application déclare la radio au système (API Media Session : titre, lecture/pause, boutons de l'écran de verrouillage). Mais iOS décide seul s'il garde l'audio d'une application web installée quand l'écran se verrouille ou qu'on change d'application ; il peut le suspendre. **Non vérifié sur un vrai iPhone.** Pour une radio fiable en arrière-plan, l'app Android (service de premier plan) reste la solution. Safari lit nativement le HLS ; Chrome/Firefox de bureau n'ont pas de lecteur HLS (hls.js non embarqué).
- Pas de mode hors ligne (volontaire : pas de cache à purger après une mise à jour).
- Le jeton de session est gardé dans le stockage du navigateur (localStorage), moins protégé que le coffre Android.
