#!/usr/bin/env bash
# Applique dans Supabase les mises à jour (supabase/migrations) qui n'y sont pas encore.
# Lancé par GitHub à chaque envoi sur main. Plus rien à coller à la main.
# Besoin : le secret GitHub SUPABASE_ACCESS_TOKEN (jeton personnel Supabase).
set -euo pipefail
REF="${SUPABASE_PROJECT_REF:-ixiidmyubrejmfqmargx}"
API="https://api.supabase.com/v1/projects/$REF/database/query"
# Tout ce qui est jusqu'ici a déjà été collé à la main : on le note comme fait, sans le relancer.
BASELINE="20261201000027"

if [ -z "${SUPABASE_ACCESS_TOKEN:-}" ]; then
  echo "::warning::Secret SUPABASE_ACCESS_TOKEN absent : rien n'est appliqué."
  exit 0
fi

q() { # exécute du SQL (fichier ou texte sur l'entrée standard), affiche la réponse JSON
  local out code
  out=$(jq -Rs '{query: .}' | curl -sS -w '\n%{http_code}' -X POST "$API" \
    -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" -H "Content-Type: application/json" --data-binary @-)
  code=$(tail -n1 <<<"$out"); out=$(sed '$d' <<<"$out")
  if [ "$code" -ge 300 ]; then echo "Erreur $code : $out" >&2; return 1; fi
  printf '%s' "$out"
}

q <<'SQL' >/dev/null
create table if not exists public._bohemia_migrations (name text primary key, applied_at timestamptz not null default now(), auto boolean not null default true);
alter table public._bohemia_migrations enable row level security;
revoke all on public._bohemia_migrations from anon, authenticated;
SQL

done_list=$(echo "select coalesce(json_agg(name), '[]') as n from public._bohemia_migrations;" | q | jq -r '.[0].n[]?')

applied=0
for f in supabase/migrations/*.sql; do
  name=$(basename "$f" .sql); ver=${name%%_*}
  if grep -qx "$name" <<<"$done_list"; then continue; fi
  if [[ "$ver" < "$BASELINE" || "$ver" == "$BASELINE" ]]; then
    echo "insert into public._bohemia_migrations (name, auto) values ('$name', false) on conflict do nothing;" | q >/dev/null
    continue
  fi
  echo "→ $name"
  q < "$f" >/dev/null
  echo "insert into public._bohemia_migrations (name) values ('$name') on conflict do nothing;" | q >/dev/null
  applied=$((applied + 1))
done
echo "Mises à jour appliquées : $applied"
