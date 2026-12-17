# Une application par église

Chaque église a un dossier `churches/<slug>/church.json` :

| Champ | Rôle |
|---|---|
| `slug` | identifiant de l'église (minuscules, chiffres, tirets) — le même que dans la base |
| `appName` | nom affiché sous l'icône |
| `applicationId` | identifiant unique de l'app (ex. `online.jcmultimedia.eglise-x`) — **définitif une fois publié** |
| `apiBaseUrl` | adresse https du serveur de CETTE église |

Le thème, les langues, les rubriques et le contenu ne sont PAS ici : ils sont lus au démarrage depuis le serveur (`/api/config`) et se changent depuis le tableau de bord, sans recompiler.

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
Par défaut, ~30 Mo, ARM 32 + 64 bits, Android 7.0 et plus (ADR-009).
`ABIS=android-arm64 scripts/build-church-app.sh demo` : ~17 Mo, téléphones 64 bits seulement.
`ABIS=android-arm,android-arm64,android-x64 scripts/build-church-app.sh demo` : ~48 Mo, ajoute les appareils x86.
Conservez `dist/<slug>/symbols/` de chaque version publiée.

`bibles` (optionnel) : liste d'identifiants de fichiers `bible/<id>.json` à embarquer pour cette église (ex. `["ma-bible-protestante"]`). Absent = toutes les Bibles du dossier `bible/`.
