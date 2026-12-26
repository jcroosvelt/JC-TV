#!/usr/bin/env bash
# Fabrique l'application Android d'une église. Usage : scripts/build-church-app.sh <slug> [--aab]
set -euo pipefail
slug="${1:-}"; kind="apk"; [ "${2:-}" = "--aab" ] && kind="aab"
root="$(cd "$(dirname "$0")/.." && pwd)"
[[ "$slug" =~ ^[a-z0-9-]{2,40}$ ]] || { echo "Usage : $0 <slug> [--aab]  (slug : minuscules, chiffres, tirets)" >&2; exit 2; }
cfg="$root/churches/$slug/church.json"
[ -f "$cfg" ] || { echo "Introuvable : $cfg" >&2; exit 2; }

read_field() { node -e 'const c=require(process.argv[1]);const v=c[process.argv[2]];if(typeof v!=="string"||!v)process.exit(3);process.stdout.write(v)' "$cfg" "$1" \
  || { echo "Champ manquant ou invalide dans church.json : $1" >&2; exit 2; }; }
file_slug="$(read_field slug)"; app_name="$(read_field appName)"; app_id="$(read_field applicationId)"; api="$(read_field apiBaseUrl)"
[ "$file_slug" = "$slug" ] || { echo "Le slug de church.json ($file_slug) ne correspond pas au dossier ($slug)" >&2; exit 2; }
[[ "$app_id" =~ ^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$ ]] || { echo "applicationId invalide : $app_id" >&2; exit 2; }
[[ "$api" =~ ^https:// || "${ALLOW_HTTP:-}" = "1" ]] || { echo "apiBaseUrl doit être en https (ALLOW_HTTP=1 pour un essai local)" >&2; exit 2; }

# Bibles embarquées : champ optionnel "bibles": ["id", ...] ; absent = toutes celles de bible/*.json.
# Chaque fichier est VALIDÉ (licence, source, canon) avant d'être copié dans l'application.
bible_ids="$(node -e 'const c=require(process.argv[1]);process.stdout.write(Array.isArray(c.bibles)?c.bibles.join(" "):"*")' "$cfg")"
assets="$root/apps/mobile/assets/bible"; rm -f "$assets"/*.json
if [ "$bible_ids" = "*" ]; then bible_ids="$(cd "$root/bible" 2>/dev/null && ls *.json 2>/dev/null | sed 's/\.json$//' | tr '\n' ' ' || true)"; fi
embedded=""
for b in $bible_ids; do
  [[ "$b" =~ ^[a-z0-9-]{2,40}$ ]] || { echo "Identifiant de Bible invalide : $b" >&2; exit 2; }
  [ -f "$root/bible/$b.json" ] || { echo "Bible introuvable : bible/$b.json" >&2; exit 2; }
  node "$root/scripts/validate-bible.mjs" "$root/bible/$b.json" > /dev/null || { echo "Bible invalide : bible/$b.json (voir node scripts/validate-bible.mjs)" >&2; exit 2; }
  cp "$root/bible/$b.json" "$assets/$b.json"; embedded="$embedded $b"
done
echo "Bibles embarquées :${embedded:- aucune}"
# Logo de l'église (optionnel) : churches/<slug>/logo.jpg -> écran d'accueil + icône du lanceur
if [ -f "$root/churches/$slug/logo.jpg" ]; then
  cp "$root/churches/$slug/logo.jpg" "$root/apps/mobile/assets/church/logo.jpg"
  python3 "$root/scripts/make-icons.py" "$root/churches/$slug/logo.jpg" "$root/apps/mobile/android/app/src/main/res" || echo "Icônes non régénérées (Pillow absent) : icône par défaut conservée" >&2
fi
# Notifications Android (optionnel) : churches/<slug>/google-services.json, téléchargé depuis la console Firebase (fichier non versionné).
fb="$root/churches/$slug/google-services.json"
if [ -f "$fb" ]; then
  values="$(node -e '
    const c=require(process.argv[1]), id=process.argv[2];
    const app=(c.client||[]).find((x)=>x.client_info?.android_client_info?.package_name===id);
    const v=[app?.client_info?.mobilesdk_app_id, c.project_info?.project_number, app?.api_key?.[0]?.current_key, c.project_info?.project_id];
    if (v.some((x)=>typeof x!=="string"||!/^[A-Za-z0-9:_-]+$/.test(x))) process.exit(3);
    process.stdout.write(v.join(" "));
  ' "$fb" "$app_id")" || { echo "google-services.json ne contient pas l'application $app_id : téléchargez-le après avoir ajouté cet identifiant dans Firebase." >&2; exit 2; }
  read -r CHURCH_FIREBASE_APP_ID CHURCH_FIREBASE_SENDER_ID CHURCH_FIREBASE_API_KEY CHURCH_FIREBASE_PROJECT_ID <<< "$values"
  export CHURCH_FIREBASE_APP_ID CHURCH_FIREBASE_SENDER_ID CHURCH_FIREBASE_API_KEY CHURCH_FIREBASE_PROJECT_ID
  echo "Notifications Android : Firebase ($CHURCH_FIREBASE_PROJECT_ID)"
else
  echo "Notifications Android : non configurées (pas de churches/$slug/google-services.json)"
fi
[ -z "${PREPARE_ONLY:-}" ] || exit 0

export CHURCH_APP_ID="$app_id" CHURCH_APP_NAME="$app_name"
signed="DEBUG (essais seulement, NE PAS distribuer)"
if [ -n "${CHURCH_KEYSTORE_PATH:-}" ]; then
  [ -f "$CHURCH_KEYSTORE_PATH" ] || { echo "Keystore introuvable : $CHURCH_KEYSTORE_PATH" >&2; exit 2; }
  signed="clé de l'église"
fi
echo "Église : $slug | nom : $app_name | id : $app_id | API : $api | signature : $signed"

cd "$root/apps/mobile"
# Taille : on exclut x86_64 (émulateurs PC uniquement) et on sépare les symboles de débogage.
# Par défaut : APK UNIVERSEL (ARM 32 + 64 bits, ≈ 38 Mo) : exigence du propriétaire. Variantes plus légères, à titre d'essai seulement : ABIS=android-arm64 (≈ 22 Mo) ou ABIS=android-arm (≈ 20 Mo).
abis="${ABIS:-android-arm,android-arm64}"
filters=""; for a in ${abis//,/ }; do case "$a" in android-arm) f=armeabi-v7a;; android-arm64) f=arm64-v8a;; android-x64) f=x86_64;; *) echo "ABI inconnue : $a" >&2; exit 2;; esac; filters="${filters:+$filters,}$f"; done
export CHURCH_ABI_FILTERS="$filters"
symbols="$root/dist/$slug/symbols"; mkdir -p "$symbols"   # à conserver pour lire les rapports de plantage
defs=(--dart-define=CHURCH_SLUG="$slug" --dart-define=API_BASE_URL="$api" --split-debug-info="$symbols" --target-platform "$abis")
if [ "$kind" = "aab" ]; then flutter build appbundle --release "${defs[@]}"; src="build/app/outputs/bundle/release/app-release.aab"
else flutter build apk --release "${defs[@]}"; src="build/app/outputs/flutter-apk/app-release.apk"; fi

version="$(grep -m1 '^version:' pubspec.yaml | awk '{print $2}' | tr '+' '-')"
out="$root/dist/$slug"; mkdir -p "$out"
tag=""; [ "$abis" = "android-arm,android-arm64" ] || tag="-$(echo "$abis" | sed "s/android-//g; s/,/+/g")"
dest="$out/$slug-$version$tag.$kind"; cp "$src" "$dest"
(cd "$out" && sha256sum "$(basename "$dest")" > "$(basename "$dest").sha256")
echo "OK : $dest"; cat "$dest.sha256"
[ -n "${CHURCH_KEYSTORE_PATH:-}" ] || echo "ATTENTION : signé en debug. Voir churches/README.md pour la clé de l'église."
