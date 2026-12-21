#!/usr/bin/env bash
# DIAGNOSTIC TEMPORAIRE (lecture seule) : pourquoi le pointage ne marche plus. Aucun nom affiché.
set -euo pipefail
REF="${SUPABASE_PROJECT_REF:-ixiidmyubrejmfqmargx}"
API="https://api.supabase.com/v1/projects/$REF/database/query"
q() { jq -Rs '{query: .}' | curl -sS -X POST "$API" -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" -H "Content-Type: application/json" --data-binary @-; echo; }
echo "== office_ips"; echo "select office_ips from public.company_settings;" | q
echo "== kiosques"; echo "select left(id::text,8) id, is_active, allowed_ip, employee_id is not null as perso, last_seen_at from public.kiosk_devices order by last_seen_at desc nulls last;" | q
echo "== demandes wifi"; echo "select network, status, created_at, decided_at from public.wifi_requests order by created_at desc limit 30;" | q
echo "== pointages par jour"; echo "select work_date, count(*) filter (where not voided) n, count(distinct employee_id) pers, count(*) filter (where kiosk_id is null) sans_kiosque from public.time_punches where work_date > current_date - 14 group by 1 order by 1;" | q
echo "== dernieres migrations"; echo "select name, applied_at from public._bohemia_migrations order by applied_at desc limit 8;" | q
echo "== fonctions"; echo "select p.proname, pg_get_function_identity_arguments(p.oid) from pg_proc p where p.proname in ('kiosk_punch','self_punch','kiosk_punch_offline','scheduled_hours','recompute_attendance_day');" | q
echo "== employes actifs"; echo "select count(*) from public.employees where status='actif';" | q
echo "== notifications wifi recentes"; echo "select kind, created_at from public.notifications where kind='wifi_demande' order by created_at desc limit 10;" | q
