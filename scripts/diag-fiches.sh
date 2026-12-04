#!/usr/bin/env bash
# Diagnostic des fiches employés : résultat CHIFFRÉ (clé publique scripts/diag-pub.pem), jamais affiché (dépôt public).
set -euo pipefail
API="https://api.supabase.com/v1/projects/${SUPABASE_PROJECT_REF:-ixiidmyubrejmfqmargx}/database/query"
q() { jq -Rs '{query: .}' | curl -sS -X POST "$API" -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" -H "Content-Type: application/json" --data-binary @-; }
q > out.json <<'SQL'
select json_build_object(
 'emps', (select json_agg(json_build_object('id', e.id, 'fn', e.first_name, 'ln', e.last_name, 'notes', e.notes, 'status', e.status,
          'emp', to_jsonb(e) - 'notes', 'priv', to_jsonb(p) - 'bank_rib' - 'cin')) from public.employees e left join public.employee_private p on p.employee_id = e.id),
 'audit', (select json_agg(a) from (select id, occurred_at, actor_employee_id, table_name, record_id, action, old_data, new_data from public.audit_log
          where table_name in ('employees', 'employee_private') order by id desc limit 300) a),
 'scan', (select json_agg(json_build_object('t', table_name, 'n', (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I t where t::text ilike ''%%habitation%%'' or t::text ilike ''%%adresse%%''', table_name), false, true, '')))[1]::text))
          from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE')
) as d;
SQL
echo "Taille du résultat : $(wc -c < out.json) octets"
openssl rand -out k.bin 32
openssl enc -aes-256-cbc -pbkdf2 -salt -in out.json -out diag.enc -pass file:k.bin
openssl pkeyutl -encrypt -pubin -inkey scripts/diag-pub.pem -in k.bin -out diag.key.enc
rm -f out.json k.bin
