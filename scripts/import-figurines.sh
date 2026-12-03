#!/usr/bin/env bash
# Déchiffre chaque envoi de import-figurines/ et range les photos dans Supabase (Storage « figurines » + tables).
# N'affiche AUCUN nom ni photo dans le journal (le dépôt est public) : seulement des nombres.
set -euo pipefail
shopt -s nullglob
REF="${SUPABASE_PROJECT_REF:-ixiidmyubrejmfqmargx}"
API="https://api.supabase.com/v1/projects/$REF"
[ -n "${SUPABASE_ACCESS_TOKEN:-}" ] || { echo "::warning::Secret SUPABASE_ACCESS_TOKEN absent"; exit 0; }
packs=(import-figurines/*.tar.enc)
[ ${#packs[@]} -gt 0 ] || { echo "Aucun envoi à importer."; exit 0; }

q() { jq -Rs '{query: .}' | curl -sS -f -X POST "$API/database/query" -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" -H "Content-Type: application/json" --data-binary @-; }
SKEY=$(curl -sS -f "$API/api-keys?reveal=true" -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" | jq -r '[.[] | select(.name == "service_role")][0].api_key')
[ -n "$SKEY" ] && [ "$SKEY" != "null" ] || { echo "::error::Clé de service introuvable"; exit 1; }
echo "::add-mask::$SKEY"
sqls() { printf "%s" "$1" | sed "s/'/''/g"; }

total=0
for pack in "${packs[@]}"; do
  base=${pack%.tar.enc}
  work=$(mktemp -d)
  openssl pkeyutl -decrypt -inkey .fig-key/private.pem -pkeyopt rsa_padding_mode:oaep -pkeyopt rsa_oaep_md:sha256 -in "$base.key.enc" -out "$work/k"
  openssl enc -d -aes-256-cbc -pbkdf2 -iter 100000 -pass "file:$work/k" -in "$pack" -out "$work/p.tar"
  mkdir "$work/x" && tar -xf "$work/p.tar" -C "$work/x"
  # Structure : <kind>/<nom du dossier>/<photo>.jpg  (kind = theme | prenom | pancarte | a-trier)
  while IFS= read -r -d '' f; do
    rel=${f#"$work/x/"}; kind=${rel%%/*}; rest=${rel#*/}
    if [ "$kind" = "a-trier" ]; then theme="null"; prefix="inbox"
    else
      name=${rest%/*}; name=$(sqls "$name")
      tid=$(echo "insert into public.figurine_themes (kind, name) values ('$kind', '$name') on conflict (kind, lower(trim(name))) do update set name = public.figurine_themes.name returning id;" | q | jq -r '.[0].id')
      theme="'$tid'"; prefix="$tid"
    fi
    path="$prefix/import-$(date +%s%N | cut -c1-16)-$RANDOM.jpg"
    curl -sS -f -X POST "https://$REF.supabase.co/storage/v1/object/figurines/$path" -H "Authorization: Bearer $SKEY" -H "apikey: $SKEY" -H "Content-Type: image/jpeg" --data-binary "@$f" >/dev/null
    echo "insert into public.figurine_photos (theme_id, path) values ($theme, '$path');" | q >/dev/null
    total=$((total + 1))
  done < <(find "$work/x" -type f \( -iname '*.jpg' -o -iname '*.jpeg' \) -print0)
  rm -rf "$work"
done
echo "Photos importées : $total"
