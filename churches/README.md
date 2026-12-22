# Une application par église

Chaque église a un dossier `churches/<slug>/church.json` :

| Champ | Rôle |
|---|---|
| `slug` | identifiant de l'église (minuscules, chiffres, tirets) — le même que dans la base |
| `appName` | nom affiché sous l'icône |
| `applicationId` | identifiant unique de l'app (ex. `online.jcmultimedia.eglise-x`) — **définitif une fois publié** |
| `apiBaseUrl` | adresse https du serveur de CETTE église |

Le thème, les langues, les rubriques et le contenu ne sont PAS ici : ils sont lus au démarrage depuis le serveur (`/api/config`) et se changent depuis le tableau de bord, sans recompiler.

## Créer une nouvelle église d'un coup
```bash
node scripts/new-church.mjs --slug saint-pierre --name "Paroisse Saint-Pierre" --app-name "Saint Pierre TV" \
  --logo ./logo.png --api-url https://saint-pierre.vercel.app [--short "Saint-Pierre"] [--languages fr] [--build]
```
Crée `churches/<slug>/` : `church.json`, `logo.jpg`, icônes web, `SETUP.md` (pas à pas Neon + Vercel, sans secret) ; `--build` fabrique aussi l'APK universel. Refuse les doublons (slug, adresse, identifiant d'application). Le logo et les icônes sont copiés dans le serveur de l'église à chaque déploiement (`scripts/church-assets.mjs`, selon `CHURCH_SLUG`). L'application web (`/app`) est commune : rien à fabriquer. Le projet Neon et le projet Vercel se créent ensuite (comptes du propriétaire).

## Fabriquer l'app d'une église
```bash
scripts/build-church-app.sh demo          # APK (installation directe)
scripts/build-church-app.sh demo --aab    # AAB (Google Play)
```
Résultat dans `dist/<slug>/` avec une somme de contrôle SHA-256.

## Signature (obligatoire pour distribuer)
Sans clé, le script produit un APK signé en *debug* : **à ne jamais distribuer**.
```bash
scripts/new-church-keystore.sh demo       # crée la clé HORS du dépôt (~/.jc-keys/)
export CHURCH_KEYSTORE_PATH=~/.jc-keys/demo.jks CHURCH_KEY_ALIAS=demo \
       CHURCH_KEYSTORE_PASSWORD=... CHURCH_KEY_PASSWORD=...
scripts/build-church-app.sh demo
```
**Sauvegardez chaque clé et son mot de passe dans un endroit sûr.** Perdue, elle ne peut pas être remplacée : les utilisateurs ne pourraient plus mettre l'app à jour.

## Taille et compatibilité
Par défaut : APK **universel** (ARM 32 + 64 bits), ~38 Mo, Android 7.0 et plus (exigence du propriétaire).
`ABIS=android-arm64 scripts/build-church-app.sh demo` : ~22 Mo, téléphones 64 bits seulement (essai, pas pour distribuer).
`ABIS=android-arm,android-arm64,android-x64 scripts/build-church-app.sh demo` : ~48 Mo, ajoute les appareils x86.
Conservez `dist/<slug>/symbols/` de chaque version publiée.

`bibles` (optionnel) : liste d'identifiants de fichiers `bible/<id>.json` à embarquer pour cette église (ex. `["ma-bible-protestante"]`). Absent = toutes les Bibles du dossier `bible/`.
