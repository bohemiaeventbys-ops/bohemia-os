#!/usr/bin/env bash
# Vérifie qu'une sauvegarde de la base se restaure : export complet, restauration dans une base vide,
# comparaison du nombre de lignes des tables importantes. BASE LOCALE SEULEMENT (données fictives).
set -euo pipefail
# Les outils de la même version que la base : ceux du conteneur local de Supabase
C=$(docker ps --format '{{.Names}}' | grep '^supabase_db_' | head -1)
[ -n "$C" ] || { echo "Base locale introuvable (npx supabase start)"; exit 1; }
psql() { docker exec -i "$C" psql "$@"; }
pg_dump() { docker exec -i "$C" pg_dump "$@"; }
pg_restore() { docker exec -i "$C" pg_restore "$@"; }
H="-U postgres"
TABLES="events clients quotes contracts event_items stock_items stock_scans field_punches staff_expenses newsletter_contacts audit_log"
dump=/tmp/bohemia-verif.dump
pg_dump $H -d postgres -Fc -f "$dump"
psql $H -d postgres -qc "drop database if exists verif_restauration" -c "create database verif_restauration"
pg_restore $H -d verif_restauration "$dump" 2> /tmp/restore.err || true
ok=1
for t in $TABLES; do
  a=$(psql $H -d postgres -tAc "select count(*) from public.$t" 2>/dev/null || echo "-")
  b=$(psql $H -d verif_restauration -tAc "select count(*) from public.$t" 2>/dev/null || echo "-")
  printf "%-22s origine %-6s restaurée %-6s %s\n" "$t" "$a" "$b" "$([ "$a" = "$b" ] && echo OK || echo ÉCART)"
  [ "$a" = "$b" ] || ok=0
done
psql $H -d postgres -qc "drop database verif_restauration"
[ $ok = 1 ] && echo "Sauvegarde restaurée : toutes les tables identiques." || { echo "Écart : voir /tmp/restore.err"; exit 1; }
