# Application web installable (PWA) — iPhone et Android

Un seul programme (Flutter Web) sert **toutes** les églises : `apps/admin/public/app`, servi à `https://<serveur de l'église>/app`. Le nom, les couleurs, le logo et les données viennent du serveur de chaque église à l'exécution (`/api/config`, `/logo.jpg`, `/pwa/manifest`) : rien à recompiler pour ajouter une église (il suffit que son serveur Vercel/Neon existe).

## Installer sur iPhone
Safari → ouvrir `https://<serveur de l'église>/app` → bouton Partager → **Sur l'écran d'accueil**. L'icône (logo de l'église) ouvre l'application en plein écran, sans barre Safari. (Chrome et Firefox sur iPhone ne proposent pas l'installation : utiliser Safari.)
Android (Chrome) : menu ⋮ → Installer l'application.

## Fabriquer / mettre à jour
`scripts/build-web-app.sh` (Flutter installé) : valide les Bibles de `bible/`, compile, retire les variantes CanvasKit inutiles (≈ 23 Mo), range le résultat dans `apps/admin/public/app` — **à committer** (Vercel ne compile pas Flutter). `app-shell.html` est servi par `/pwa/index` avec le nom de l'église.

## Sécurité
`/app` et `/pwa` ont leur propre CSP (WebAssembly pour CanvasKit, cadre YouTube) ; tout le reste du serveur garde la CSP stricte (test `headers.test.ts`). L'application web utilise le même jeton Bearer que l'app Android, même origine (pas de CORS).

## Limites honnêtes
- **Vérifié :** chargement et connexion dans Chromium avec l'identité d'un iPhone, aucune erreur réseau ni de console, CSP comprise. **Non vérifié sur un vrai iPhone / Safari.**
- iOS suspend l'audio d'une PWA dès que l'écran se verrouille ou qu'on change d'application : la radio **ne joue pas en arrière-plan** (l'app Android, si). Safari lit nativement le HLS ; Chrome/Firefox de bureau n'ont pas de lecteur HLS (hls.js non embarqué).
- Pas de notifications push sur la PWA (iOS ≥ 16.4 les permet, non réalisé).
- Pas de mode hors ligne (volontaire : pas de cache à purger après une mise à jour).
- Le jeton de session est gardé dans le stockage du navigateur (localStorage), moins protégé que le coffre Android.
