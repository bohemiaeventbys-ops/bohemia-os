#!/usr/bin/env bash
# Déchiffre chaque envoi de import-fichiers/ et le range dans l'espace « Fichiers » (Storage « shared-files » + table shared_files).
# Archive : <section>/<rubrique>/<titre>.<ext>  (section = ohmybox | bohemia ; rubrique = catalogue | prix | gabarit | contrat | autre)
# N'affiche AUCUN nom dans le journal (le dépôt est public) : seulement des nombres.
set -euo pipefail
shopt -s nullglob
REF="${SUPABASE_PROJECT_REF:-ixiidmyubrejmfqmargx}"
API="https://api.supabase.com/v1/projects/$REF"
[ -n "${SUPABASE_ACCESS_TOKEN:-}" ] || { echo "::warning::Secret SUPABASE_ACCESS_TOKEN absent"; exit 0; }
packs=(import-fichiers/*.tar.enc)
[ ${#packs[@]} -gt 0 ] || { echo "Aucun envoi à importer."; exit 0; }
q() { jq -Rs '{query: .}' | curl -sS -f -X POST "$API/database/query" -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" -H "Content-Type: application/json" --data-binary @-; }
SKEY=$(curl -sS -f "$API/api-keys?reveal=true" -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" | jq -r '[.[] | select(.name == "service_role")][0].api_key')
[ -n "$SKEY" ] && [ "$SKEY" != "null" ] || { echo "::error::Clé de service introuvable"; exit 1; }
echo "::add-mask::$SKEY"
sqls() { printf "%s" "$1" | sed "s/'/''/g"; }

total=0
for pack in "${packs[@]}"; do
  base=${pack%.tar.enc}; work=$(mktemp -d)
  openssl pkeyutl -decrypt -inkey .fig-key/private.pem -pkeyopt rsa_padding_mode:oaep -pkeyopt rsa_oaep_md:sha256 -in "$base.key.enc" -out "$work/k"
  openssl enc -d -aes-256-cbc -pbkdf2 -iter 100000 -pass "file:$work/k" -in "$pack" -out "$work/p.tar"
  mkdir "$work/x" && tar -xf "$work/p.tar" -C "$work/x"
  while IFS= read -r -d '' f; do
    rel=${f#"$work/x/"}; rel=${rel#./}
    sec=${rel%%/*}; r2=${rel#*/}; cat=${r2%%/*}; fn=${r2#*/}; ext=$(printf '%s' "${fn##*.}" | tr '[:upper:]' '[:lower:]')
    case "$sec" in ohmybox|bohemia) ;; *) echo "::warning::Section inconnue, fichier ignoré"; continue;; esac
    case "$cat" in catalogue|prix|gabarit|contrat|autre) ;; *) cat=autre;; esac
    case "$ext" in pdf) mime=application/pdf;; jpg|jpeg) mime=image/jpeg;; png) mime=image/png;; *) mime=application/octet-stream;; esac
    title=$(sqls "${fn%.*}"); priv=""; [ "$cat" = "prix" ] && priv="prive/"
    path="$priv$sec/import-$(date +%s%N | cut -c1-16)-$RANDOM.$ext"
    curl -sS -f -X POST "https://$REF.supabase.co/storage/v1/object/shared-files/$path" -H "Authorization: Bearer $SKEY" -H "apikey: $SKEY" -H "Content-Type: $mime" --data-binary "@$f" >/dev/null
    echo "insert into public.shared_files (section, category, title, path, mime, size_bytes, restricted, created_by)
select '$sec', '$cat', '$title', '$path', '$mime', $(stat -c %s "$f"), $([ -n "$priv" ] && echo true || echo false), null
where not exists (select 1 from public.shared_files where section = '$sec' and category = '$cat' and title = '$title');" | q >/dev/null
    total=$((total + 1))
  done < <(find "$work/x" -type f -print0)
  rm -rf "$work"
done
echo "Fichiers importés : $total"
