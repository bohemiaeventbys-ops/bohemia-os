#!/usr/bin/env bash
# Déchiffre chaque envoi de import-figurines/ et range les photos dans Supabase (Storage « figurines » + tables).
# N'affiche AUCUN nom ni photo dans le journal (le dépôt est public) : seulement des nombres.
set -euo pipefail
shopt -s nullglob
REF="${SUPABASE_PROJECT_REF:-ixiidmyubrejmfqmargx}"
API="https://api.supabase.com/v1/projects/$REF"
[ -n "${SUPABASE_ACCESS_TOKEN:-}" ] || { echo "::warning::Secret SUPABASE_ACCESS_TOKEN absent"; exit 0; }
packs=(import-figurines/*.tar.enc)
[ ${#packs[@]} -gt 0 ] || echo "Aucun envoi à importer."

q() { local out code
  out=$(jq -Rs '{query: .}' | curl -sS -w '\n%{http_code}' -X POST "$API/database/query" -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" -H "Content-Type: application/json" --data-binary @-)
  code=$(tail -n1 <<<"$out"); out=$(sed '$d' <<<"$out")
  if [ "$code" -ge 300 ]; then echo "Erreur base $code : $(printf '%s' "$out" | jq -r '.message // .' 2>/dev/null | head -c 200)" >&2; return 1; fi
  printf '%s' "$out"; }
SKEY=$(curl -sS -f "$API/api-keys?reveal=true" -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" | jq -r '[.[] | select(.name == "service_role")][0].api_key')
[ -n "$SKEY" ] && [ "$SKEY" != "null" ] || { echo "::error::Clé de service introuvable"; exit 1; }
echo "::add-mask::$SKEY"
sqls() { printf "%s" "$1" | sed "s/'/''/g"; }

# Envoie un fichier dans le dépôt de photos du stock, et renvoie son chemin
put_stock() { local p="figurines/import-$(date +%s%N | cut -c1-16)-$RANDOM.jpg"
  local c; c=$(curl -sS -o /tmp/put.out -w '%{http_code}' -X POST "https://$REF.supabase.co/storage/v1/object/stock-photos/$p" -H "Authorization: Bearer $SKEY" -H "apikey: $SKEY" -H "Content-Type: image/jpeg" --data-binary "@$1")
  if [ "$c" -ge 300 ]; then echo "Erreur photo $c : $(head -c 200 /tmp/put.out)" >&2; return 1; fi
  echo "$p"; }
# Crée un article de stock : fichier, catégorie, nom, thèmes (séparés par des virgules), quantité, note, code (facultatif, évite les doublons)
add_item() {
  if [ -n "${7:-}" ]; then
    local n; n=$(echo "select count(*)::int as n from public.stock_items where upper(code) = upper('$(sqls "$7")');" | q | jq -r '.[0].n')
    [ "$n" = "0" ] || return 0
  fi
  local path; path=$(put_stock "$1") || return 1
  local cat; cat=$(sqls "$2"); local name; name=$(sqls "$3"); local note; note=$(sqls "$6")
  local th="{}"; [ -n "$4" ] && [ "$4" != "-" ] && th=$(printf '%s' "$4" | jq -Rr 'split(",") | map(gsub("^ +| +$";"")) | "{" + (map("\"" + . + "\"") | join(",")) + "}"'); th=$(sqls "$th")
  echo "insert into public.stock_categories (name, icon, color, sort_order) select '$cat', 'box', 'sand', 200 where not exists (select 1 from public.stock_categories where name = '$cat');
insert into public.stock_items (code, name, category_id, themes, qty_good, unit, photo_path, photo_paths, notes)
values (nullif('$(sqls "${7:-}")', ''), '$name', (select id from public.stock_categories where name = '$cat'), '$th'::text[], ${5:-1}, 'pièce', '$path', array['$path'], nullif('$note',''));" | q >/dev/null; }

# Les figurines sont dans le stock (catégorie « Figurines polypro ») : on y déplace ce qui reste dans l'ancien menu Figurines.
# 1) les photos importées le 3 déc sont renvoyées avec un vrai nom : on les retire ici ; 2) le reste devient des articles.
# essai du 3 déc 15h27 interrompu : on retire les articles créés sans code, ils sont recréés ci-dessous
echo "delete from public.stock_items where photo_path like 'figurines/import-%' and code is null and created_at >= '2026-12-03 15:20+00' and created_at < '2026-12-03 15:40+00';" | q >/dev/null || true
echo "delete from public.figurine_photos where path like '%/import-%' and created_at >= '2026-12-03 14:00+00' and created_at < '2026-12-03 16:00+00';" | q >/dev/null || true
moved=0
while IFS=$'\t' read -r pid ppath kind tname; do
  [ -n "$pid" ] || continue
  f=$(mktemp)
  if curl -sS -f "https://$REF.supabase.co/storage/v1/object/figurines/$ppath" -H "Authorization: Bearer $SKEY" -H "apikey: $SKEY" -o "$f"; then
    case "$kind" in prenom) th="Prénoms"; nm="Prénom $tname";; pancarte) th="Pancartes stands"; nm="Pancarte $tname";; theme) th="$tname"; nm="Figurine $tname";; *) th=""; nm="Figurine à ranger";; esac
    add_item "$f" "Figurines polypro" "$nm" "$th" 1 "Figurine en polypro."
    echo "delete from public.figurine_photos where id = '$pid';" | q >/dev/null; moved=$((moved + 1))
  fi
  rm -f "$f"
done < <(echo "select p.id, p.path, coalesce(t.kind, '') as kind, coalesce(t.name, '') as tname from public.figurine_photos p left join public.figurine_themes t on t.id = p.theme_id;" | q | jq -r '.[] | [.id, .path, .kind, .tname] | @tsv' 2>/dev/null || true)
echo "Anciennes figurines passées au stock : $moved"

total=0; fails=0
for pack in "${packs[@]}"; do
  base=${pack%.tar.enc}
  work=$(mktemp -d)
  openssl pkeyutl -decrypt -inkey .fig-key/private.pem -pkeyopt rsa_padding_mode:oaep -pkeyopt rsa_oaep_md:sha256 -in "$base.key.enc" -out "$work/k"
  openssl enc -d -aes-256-cbc -pbkdf2 -iter 100000 -pass "file:$work/k" -in "$pack" -out "$work/p.tar"
  mkdir "$work/x" && tar -xf "$work/p.tar" -C "$work/x"
  # Articles de stock : stock/manifest.tsv (fichier, catégorie, nom, thèmes ou « - », quantité, note ; aucune colonne vide) + stock/<fichier>.jpg
  if [ -f "$work/x/stock/manifest.tsv" ]; then
    ln=0
    while IFS=$'\t' read -r f cat name th qty note; do
      ln=$((ln + 1))
      [ -n "$f" ] && [ -f "$work/x/stock/$f" ] || { echo "Ligne $ln : fichier absent"; continue; }
      code=$(basename "$f" .jpg | tr '[:lower:]' '[:upper:]')
      if add_item "$work/x/stock/$f" "$cat" "$name" "$th" "$qty" "$note" "$code"; then total=$((total + 1)); else echo "::warning::Échec ligne $ln"; fails=$((fails + 1)); fi
    done < "$work/x/stock/manifest.tsv"
    rm -rf "$work/x/stock"
  fi
  # Structure : <kind>/<nom du dossier>/<photo>.jpg  (kind = theme | prenom | pancarte | a-trier)
  while IFS= read -r -d '' f; do
    rel=${f#"$work/x/"}; kind=${rel%%/*}; rest=${rel#*/}; name=${rest%/*}
    case "$kind" in prenom) th="Prénoms"; nm="Prénom $name";; pancarte) th="Pancartes stands"; nm="Pancarte $name";; theme) th="$name"; nm="Figurine $name";; *) th=""; nm="Figurine à ranger";; esac
    if add_item "$f" "Figurines polypro" "$nm" "$th" 1 "Figurine en polypro."; then total=$((total + 1)); else fails=$((fails + 1)); fi
  done < <(find "$work/x" -type f \( -iname '*.jpg' -o -iname '*.jpeg' \) -print0)
  rm -rf "$work"
done
# Supports à gâteau (3 déc) : icône gâteau, et les anciens supports rangés dans « Tables & mobilier » y sont déplacés.
echo "update public.stock_categories set icon = 'cake', color = 'rose' where name = 'Supports à gâteau' and icon = 'box';
update public.stock_items set category_id = (select id from public.stock_categories where name = 'Supports à gâteau')
 where name ilike 'Support à gâteau%' and exists (select 1 from public.stock_categories where name = 'Supports à gâteau');" | q >/dev/null || true
echo "Articles ajoutés au stock : $total (échecs : $fails)"
[ "$fails" -eq 0 ] || exit 1
