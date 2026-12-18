#!/usr/bin/env bash
# Sauvegarde logique d'une base d'église (format pg_dump « custom », compressé). Usage : DATABASE_URL=... scripts/backup-db.sh [dossier]
# La chaîne de connexion vient de l'environnement : elle n'est jamais écrite dans un fichier ni affichée.
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL est requis (variable d environnement, jamais en argument)}"
out="${1:-backups}"; mkdir -p "$out"; chmod 700 "$out"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"; file="$out/church-$stamp.dump"
pg_dump --format=custom --no-owner --no-privileges --dbname="$DATABASE_URL" --file="$file"
chmod 600 "$file"
( cd "$out" && sha256sum "$(basename "$file")" > "$(basename "$file").sha256" )
echo "Sauvegarde : $file ($(du -h "$file" | cut -f1))"
echo "Empreinte  : $(cut -d' ' -f1 "$file.sha256")"
echo "ATTENTION : ce fichier contient les données personnelles de l'église. Le chiffrer et le stocker hors du dépôt (jamais dans Git)."
