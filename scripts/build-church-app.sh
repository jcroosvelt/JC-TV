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

export CHURCH_APP_ID="$app_id" CHURCH_APP_NAME="$app_name"
signed="DEBUG (essais seulement, NE PAS distribuer)"
if [ -n "${CHURCH_KEYSTORE_PATH:-}" ]; then
  [ -f "$CHURCH_KEYSTORE_PATH" ] || { echo "Keystore introuvable : $CHURCH_KEYSTORE_PATH" >&2; exit 2; }
  signed="clé de l'église"
fi
echo "Église : $slug | nom : $app_name | id : $app_id | API : $api | signature : $signed"

cd "$root/apps/mobile"
defs=(--dart-define=CHURCH_SLUG="$slug" --dart-define=API_BASE_URL="$api")
if [ "$kind" = "aab" ]; then flutter build appbundle --release "${defs[@]}"; src="build/app/outputs/bundle/release/app-release.aab"
else flutter build apk --release "${defs[@]}"; src="build/app/outputs/flutter-apk/app-release.apk"; fi

version="$(grep -m1 '^version:' pubspec.yaml | awk '{print $2}' | tr '+' '-')"
out="$root/dist/$slug"; mkdir -p "$out"
dest="$out/$slug-$version.$kind"; cp "$src" "$dest"
(cd "$out" && sha256sum "$(basename "$dest")" > "$(basename "$dest").sha256")
echo "OK : $dest"; cat "$dest.sha256"
[ -n "${CHURCH_KEYSTORE_PATH:-}" ] || echo "ATTENTION : signé en debug. Voir churches/README.md pour la clé de l'église."
