#!/usr/bin/env bash
# Crée la clé de signature d'une église, HORS du dépôt. Usage : scripts/new-church-keystore.sh <slug>
set -euo pipefail
slug="${1:-}"; [[ "$slug" =~ ^[a-z0-9-]{2,40}$ ]] || { echo "Usage : $0 <slug>" >&2; exit 2; }
dir="${HOME}/.jc-keys"; mkdir -p "$dir"; chmod 700 "$dir"
ks="$dir/$slug.jks"; [ ! -e "$ks" ] || { echo "Existe déjà : $ks (non écrasé)" >&2; exit 1; }
read -r -s -p "Mot de passe de la clé (12+ caractères) : " pw; echo
[ "${#pw}" -ge 12 ] || { echo "Trop court" >&2; exit 2; }
keytool -genkeypair -v -keystore "$ks" -alias "$slug" -keyalg RSA -keysize 4096 -validity 10000 \
  -storepass "$pw" -keypass "$pw" -dname "CN=$slug, O=JC Multimedia"
chmod 600 "$ks"
echo "Clé créée : $ks"
echo "SAUVEGARDEZ ce fichier ET son mot de passe ailleurs (perdue = mises à jour impossibles). Ne jamais les mettre dans Git."
