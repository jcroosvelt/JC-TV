#!/usr/bin/env bash
# Teste une sauvegarde : vérifie l'empreinte, restaure dans une base TEMPORAIRE, compare les nombres de lignes, puis supprime la base.
# Usage : ADMIN_URL=postgres://.../postgres scripts/restore-check.sh <fichier.dump> [url-de-la-base-source-pour-comparaison]
# ADMIN_URL : connexion d'un rôle pouvant créer une base (variable d'environnement). Ne touche JAMAIS la base source.
set -euo pipefail
dump="${1:?Usage : restore-check.sh <fichier.dump> [SOURCE_URL via env SOURCE_URL]}"
: "${ADMIN_URL:?ADMIN_URL est requis (base d administration pour créer la base temporaire)}"
[ -f "$dump" ] || { echo "Introuvable : $dump" >&2; exit 2; }
if [ -f "$dump.sha256" ]; then ( cd "$(dirname "$dump")" && sha256sum -c "$(basename "$dump").sha256" ) || { echo "ÉCHEC : empreinte différente, sauvegarde corrompue" >&2; exit 1; }; else echo "Pas d'empreinte à comparer (fichier .sha256 absent)"; fi
tmp="restore_check_$$"
base="${ADMIN_URL%/*}"
cleanup() { psql "$ADMIN_URL" -qc "DROP DATABASE IF EXISTS $tmp WITH (FORCE)" >/dev/null 2>&1 || true; }
trap cleanup EXIT
psql "$ADMIN_URL" -qc "CREATE DATABASE $tmp"
# Les rôles (app_user) doivent exister dans la base cible : ils sont créés par les migrations, pas par la sauvegarde (--no-privileges).
psql "$ADMIN_URL" -qc "DO \$\$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='app_user') THEN CREATE ROLE app_user NOLOGIN NOBYPASSRLS; END IF; END \$\$" 
pg_restore --no-owner --no-privileges --exit-on-error --dbname="$base/$tmp" "$dump"
count() { psql "$1" -Atc "SELECT string_agg(relname || '=' || n, ',' ORDER BY relname) FROM (SELECT c.relname, (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM %I', c.relname), false, true, '')))[1]::text::int AS n FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relkind='r') x"; }
restored="$(count "$base/$tmp")"
echo "Tables restaurées : $(echo "$restored" | tr ',' '\n' | wc -l)"
echo "Migrations appliquées : $(psql "$base/$tmp" -Atc 'SELECT count(*) FROM schema_migrations')"
if [ -n "${SOURCE_URL:-}" ]; then
  src="$(count "$SOURCE_URL")"
  [ "$src" = "$restored" ] && echo "OK : les nombres de lignes de toutes les tables sont identiques à la source." || { echo "ÉCART entre la source et la restauration :" >&2; diff <(echo "$src" | tr ',' '\n') <(echo "$restored" | tr ',' '\n') >&2 || true; exit 1; }
else
  echo "OK : restauration réussie (aucune base source fournie pour comparer)."
fi
