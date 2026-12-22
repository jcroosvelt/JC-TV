#!/usr/bin/env bash
# Fabrique l'application web (PWA, installable sur iPhone et Android) : UN SEUL programme pour toutes les églises.
# Le nom, les couleurs, le logo et les données viennent du serveur de chaque église à l'exécution.
# Résultat : apps/admin/public/app (à committer ; servi sur https://<serveur de l'église>/app). Usage : scripts/build-web-app.sh
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
assets="$root/apps/mobile/assets/bible"; rm -f "$assets"/*.json
for f in "$root"/bible/*.json; do
  [ -e "$f" ] || continue
  node "$root/scripts/validate-bible.mjs" "$f" > /dev/null || { echo "Bible invalide : $f" >&2; exit 2; }
  cp "$f" "$assets/"
done
cd "$root/apps/mobile"
flutter build web --release --base-href /app/ --pwa-strategy=none --no-web-resources-cdn --dart-define=API_BASE_URL=
out="$root/apps/admin/public/app"; rm -rf "$out"; mkdir -p "$out"
cp -r build/web/. "$out/"
mv "$out/index.html" "$out/app-shell.html"          # servi par /pwa/index avec le nom de l'église
rm -f "$out/assets/assets/church/logo.jpg"   # le logo vient du serveur de chaque église
rm -f "$out/manifest.json" "$out/flutter.js.map" "$out/version.json"
# CanvasKit : on garde ce que les navigateurs d'iPhone et Android chargent (variante complète + variante « chromium ») ; on retire skwasm et le profilage.
rm -rf "$out/canvaskit/webparagraph" "$out/canvaskit/wimp."* "$out/canvaskit/skwasm"* "$out/canvaskit/profiling" "$out/canvaskit/"*.symbols "$out/canvaskit/chromium/"*.symbols
du -sh "$out"
