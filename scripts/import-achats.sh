#!/usr/bin/env bash
# Déchiffre chaque envoi de import-achats/ : achats.json (+ photos/) et ventes.json.
# - Photos : Storage « purchase-files », expenses/rappro/<legacy_id>.jpg
# - Factures : table expenses (legacy_id = rappro-…, relancer l'import ne crée pas de doublon ;
#   une facture déjà saisie dans l'appli, même fournisseur + même n° ou même montant + même date, n'est pas recréée)
# - Virements reçus : table bank_lines (category = vente)
# N'affiche AUCUN nom ni montant dans le journal (le dépôt est public) : seulement des nombres de lignes.
set -euo pipefail
shopt -s nullglob
REF="${SUPABASE_PROJECT_REF:-ixiidmyubrejmfqmargx}"
API="https://api.supabase.com/v1/projects/$REF"
[ -n "${SUPABASE_ACCESS_TOKEN:-}" ] || { echo "::warning::Secret SUPABASE_ACCESS_TOKEN absent"; exit 0; }
packs=(import-achats/*.tar.enc)
[ ${#packs[@]} -gt 0 ] || { echo "Aucun envoi à importer."; exit 0; }
q() { jq -Rs '{query: .}' | curl -sS -f -X POST "$API/database/query" -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" -H "Content-Type: application/json" --data-binary @-; }
SKEY=$(curl -sS -f "$API/api-keys?reveal=true" -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" | jq -r '[.[] | select(.name == "service_role")][0].api_key')
[ -n "$SKEY" ] && [ "$SKEY" != "null" ] || { echo "::error::Clé de service introuvable"; exit 1; }
echo "::add-mask::$SKEY"

# Colonnes nécessaires (au cas où la mise à jour de la base n'est pas encore passée)
q < supabase/migrations/20261208000090_factures_achat_rapprochement.sql >/dev/null

for pack in "${packs[@]}"; do
  base=${pack%.tar.enc}; work=$(mktemp -d)
  openssl pkeyutl -decrypt -inkey .fig-key/private.pem -pkeyopt rsa_padding_mode:oaep -pkeyopt rsa_oaep_md:sha256 -in "$base.key.enc" -out "$work/k"
  openssl enc -d -aes-256-cbc -pbkdf2 -iter 100000 -pass "file:$work/k" -in "$pack" -out "$work/p.tar"
  mkdir "$work/x" && tar -xf "$work/p.tar" -C "$work/x"

  photos=0
  if [ -f "$work/x/achats.json" ]; then
    while IFS=$'\t' read -r lid photo; do
      [ -n "$photo" ] && [ -f "$work/x/photos/$photo" ] || continue
      curl -sS -f -X POST "https://$REF.supabase.co/storage/v1/object/purchase-files/expenses/rappro/$lid.jpg" \
        -H "Authorization: Bearer $SKEY" -H "apikey: $SKEY" -H "Content-Type: image/jpeg" -H "x-upsert: true" \
        --data-binary "@$work/x/photos/$photo" >/dev/null
      photos=$((photos + 1))
    done < <(jq -r '.[] | [.legacy_id, (.photo // "")] | @tsv' "$work/x/achats.json")
    json=$(sed "s/'/''/g" "$work/x/achats.json")
    if jq -e 'type == "array" and length > 0 and (.[0].only_photo == true)' "$work/x/achats.json" >/dev/null; then
    # Envoi « photos seulement » : relie la photo aux factures sans document (ou dont le document est introuvable).
    # Ne touche à rien d'autre (statut, remarques, montants).
    cat > "$work/f.sql" <<SQL
do \$\$
declare r jsonb; sid uuid; eid uuid; p text; n int := 0;
begin
  for r in select * from jsonb_array_elements('$json'::jsonb) loop
    continue when r->>'photo' is null;
    p := 'expenses/rappro/' || (r->>'legacy_id') || '.jpg';
    select id into eid from public.expenses where legacy_id = r->>'legacy_id' limit 1;
    if eid is null and r->>'supplier' is not null then
      select id into sid from public.suppliers where lower(regexp_replace(name, '[^a-zA-Z0-9]', '', 'g')) = lower(regexp_replace(r->>'supplier', '[^a-zA-Z0-9]', '', 'g')) limit 1;
      if sid is not null then
        select e.id into eid from public.expenses e where e.supplier_id = sid and (
          (r->>'number' is not null and e.invoice_number = r->>'number')
          or (e.amount_mad = (r->>'ttc')::numeric and e.invoice_date = (r->>'date')::date)) limit 1;
      end if;
    end if;
    continue when eid is null;
    update public.expenses e set invoice_path = p
     where e.id = eid and (e.invoice_path is null
       or not exists (select 1 from storage.objects o where o.bucket_id = 'purchase-files' and o.name = e.invoice_path));
    if found then n := n + 1; end if;
  end loop;
  raise notice 'documents relies %', n;
end \$\$;
select count(*) filter (where invoice_path is null and reconcile is not null and reconcile <> 'a_completer') as sans_document,
  count(*) filter (where invoice_path is not null and not exists (select 1 from storage.objects o where o.bucket_id = 'purchase-files' and o.name = invoice_path)) as document_introuvable
from public.expenses;
SQL
    q < "$work/f.sql" | jq -c '.' || { echo "::error::Liaison des photos échouée"; exit 1; }
    echo "Photos envoyées : $photos"
    else
    cat > "$work/a.sql" <<SQL
do \$\$
declare r jsonb; sid uuid; eid uuid; nm text; w text; n int; ok int := 0; skip int := 0;
begin
  for r in select * from jsonb_array_elements('$json'::jsonb) loop
    sid := null; nm := r->>'supplier';
    if nm is not null then
      select id into sid from public.suppliers where lower(regexp_replace(name, '[^a-zA-Z0-9]', '', 'g')) = lower(regexp_replace(nm, '[^a-zA-Z0-9]', '', 'g')) limit 1;
      if sid is null then
        w := lower(split_part(regexp_replace(nm, '[^a-zA-Z0-9 ]', '', 'g'), ' ', 1));
        if w = 'mandolina' then w := 'mondolina'; end if;
        if length(w) >= 3 then
          select count(*) into n from public.suppliers where lower(name) like w || '%';
          if n = 1 then select id into sid from public.suppliers where lower(name) like w || '%'; end if;
        end if;
      end if;
      if sid is null then
        insert into public.suppliers (name, kind, created_by) values (initcap(lower(nm)), 'fournisseur', null) returning id into sid;
      end if;
    end if;
    -- déjà dans l'appli (saisie à la main ou reprise de l'ancien outil) : on ne recrée pas
    eid := null;
    if not exists (select 1 from public.expenses where legacy_id = r->>'legacy_id') and sid is not null then
      select e.id into eid from public.expenses e where e.supplier_id = sid and (
        (r->>'number' is not null and e.invoice_number = r->>'number')
        or (e.amount_mad = (r->>'ttc')::numeric and e.invoice_date = (r->>'date')::date)) limit 1;
    end if;
    if eid is not null then
      -- déjà dans l'appli : on complète seulement (paiement trouvé sur le relevé, photo, remarque)
      update public.expenses set reconcile = r->>'reconcile', bank_date = (r->>'bank_date')::date, bank_label = r->>'bank_label',
        invoice_path = coalesce(invoice_path, case when r->>'photo' is not null then 'expenses/rappro/' || (r->>'legacy_id') || '.jpg' end),
        notes = coalesce(notes, r->>'notes'), vat_rate = case when coalesce(vat_rate, 0) = 0 then (r->>'vat')::numeric else vat_rate end
      where id = eid;
      skip := skip + 1; continue;
    end if;
    insert into public.expenses (legacy_id, supplier_id, label, invoice_number, invoice_date, vat_rate, amount_mad, paid_mad, paid_at,
      payment_method, notes, reconcile, bank_date, bank_label, invoice_path, created_by)
    values (r->>'legacy_id', sid, r->>'label', r->>'number', (r->>'date')::date, (r->>'vat')::numeric, (r->>'ttc')::numeric,
      (r->>'ttc')::numeric, case when r->>'reconcile' = 'releve_attente' then null else coalesce((r->>'bank_date')::date, (r->>'date')::date) end,
      r->>'method', r->>'notes', r->>'reconcile', (r->>'bank_date')::date, r->>'bank_label',
      case when r->>'photo' is not null then 'expenses/rappro/' || (r->>'legacy_id') || '.jpg' end, null)
    on conflict (legacy_id) where legacy_id is not null do update set
      supplier_id = excluded.supplier_id, label = excluded.label, invoice_number = excluded.invoice_number, invoice_date = excluded.invoice_date,
      vat_rate = excluded.vat_rate, amount_mad = excluded.amount_mad, paid_mad = excluded.paid_mad, paid_at = excluded.paid_at,
      payment_method = excluded.payment_method, notes = excluded.notes, reconcile = excluded.reconcile, bank_date = excluded.bank_date,
      bank_label = excluded.bank_label, invoice_path = excluded.invoice_path;
    ok := ok + 1;
  end loop;
  raise notice 'factures % / deja presentes %', ok, skip;
end \$\$;
select count(*) filter (where legacy_id like 'rappro-%') as nouvelles, count(*) filter (where reconcile is not null) as rapprochees, count(*) filter (where invoice_path like 'expenses/rappro/%') as avec_photo from public.expenses;
SQL
    q < "$work/a.sql" | jq -c '.' || { echo "::error::Import des factures échoué"; exit 1; }
    echo "Photos envoyées : $photos"
    fi
  fi

  if [ -f "$work/x/ventes.json" ]; then
    json=$(sed "s/'/''/g" "$work/x/ventes.json")
    cat > "$work/v.sql" <<SQL
do \$\$
declare r jsonb; lid uuid; cid uuid; nm text;
begin
  for r in select * from jsonb_array_elements('$json'::jsonb) loop
    cid := null; nm := r->>'client';
    if nm is not null then
      select id into cid from public.clients where lower(regexp_replace(name, '[^a-zA-Z0-9]', '', 'g')) = lower(regexp_replace(nm, '[^a-zA-Z0-9]', '', 'g')) limit 1;
      if cid is null then
        insert into public.clients (kind, name, source, notes, created_by) values ('entreprise', nm, 'Relevé bancaire', 'Créé depuis un virement reçu : compléter ICE, adresse, e-mail.', null) returning id into cid;
      end if;
    end if;
    select id into lid from public.bank_lines where account = 'banque' and op_date = (r->>'date')::date and credit = (r->>'amount')::numeric
      and (legacy_id is null or legacy_id <> r->>'legacy_id') limit 1;
    if lid is not null then
      update public.bank_lines set category = 'vente', client_id = coalesce(client_id, cid) where id = lid;
    else
      insert into public.bank_lines (legacy_id, account, op_date, label, credit, category, note, client_id)
      values (r->>'legacy_id', 'banque', (r->>'date')::date, r->>'label', (r->>'amount')::numeric, 'vente', 'Virement reçu : facture de vente à faire', cid)
      on conflict (legacy_id) do update set label = excluded.label, credit = excluded.credit, category = 'vente', client_id = coalesce(public.bank_lines.client_id, excluded.client_id);
    end if;
  end loop;
end \$\$;
select count(*) as virements_recus from public.bank_lines where category = 'vente';
SQL
    q < "$work/v.sql" | jq -c '.' || { echo "::error::Import des virements échoué"; exit 1; }
  fi
  # Factures de vente déjà émises (factures-ventes.json) : client, lignes, paiements reçus, lien avec le relevé.
  # Rien n'est écrit pour une facture si la vente semble déjà enregistrée (« doublon »). Relancer ne recrée rien (« deja »).
  if [ -f "$work/x/factures-ventes.json" ]; then
    json=$(sed "s/'/''/g" "$work/x/factures-ventes.json")
    cat > "$work/fv.sql" <<SQL
select set_config('import.fv', '{"cree":0,"deja":0,"doublon":0,"lignes_releve":0}', false);
do \$\$
declare
  r jsonb; cid uuid; iid uuid; res jsonb := '{"cree":0,"deja":0,"doublon":0,"lignes_releve":0}'; k text; n int; v_ttc numeric; v_ice text;
begin
  for r in select * from jsonb_array_elements('$json'::jsonb) loop
    cid := null; v_ice := nullif(regexp_replace(coalesce(r->'client'->>'ice', ''), '\D', '', 'g'), '');
    select id into cid from public.clients
    where (v_ice is not null and regexp_replace(coalesce(ice, ''), '\D', '', 'g') = v_ice)
       or lower(regexp_replace(name, '[^a-zA-Z0-9]', '', 'g')) = lower(regexp_replace(r->'client'->>'name', '[^a-zA-Z0-9]', '', 'g'))
    order by (v_ice is not null and regexp_replace(coalesce(ice, ''), '\D', '', 'g') = v_ice) desc, created_at limit 1;
    select round(sum((l->>'qty')::numeric * (l->>'unit_price')::numeric) * (1 + (r->>'vat')::numeric / 100), 2) into v_ttc from jsonb_array_elements(r->'lines') l;

    if exists (select 1 from public.invoices where legacy_id = r->>'legacy_id') then k := 'deja';
    elsif exists (
      select 1 from public.invoices i where i.number = r->>'number' or (i.status <> 'annulee' and (
        (i.client_id = cid and (i.total_mad = v_ttc or i.total_mad in (select (p->>'amount')::numeric from jsonb_array_elements(r->'payments') p)))
        or i.id in (select b.invoice_id from public.bank_lines b, jsonb_array_elements(r->'payments') p
                    where b.credit = (p->>'amount')::numeric and abs(b.op_date - (p->>'date')::date) <= 3)))) then k := 'doublon';
    else
      k := 'cree';
      if cid is null then
        insert into public.clients (kind, name, ice, city, created_by) values ('entreprise', r->'client'->>'name', v_ice, null, null) returning id into cid;
      elsif v_ice is not null then
        update public.clients set ice = v_ice where id = cid and coalesce(trim(ice), '') = '';
      end if;
      insert into public.invoices (number, kind, client_id, issue_date, vat_rate, payment_method, legacy_id, created_by)
      values (r->>'number', 'totale', cid, (r->>'date')::date, (r->>'vat')::numeric, r->>'method', r->>'legacy_id', null) returning id into iid;
      insert into public.invoice_lines (invoice_id, label, details, qty, unit_price, sort_order)
      select iid, l->>'label', l->>'details', (l->>'qty')::numeric, (l->>'unit_price')::numeric, o::int - 1 from jsonb_array_elements(r->'lines') with ordinality as t(l, o);
      insert into public.payments (invoice_id, amount_mad, paid_on, method, reference, created_by)
      select iid, (p->>'amount')::numeric, (p->>'date')::date, r->>'method', p->>'reference', null from jsonb_array_elements(r->'payments') p;
      update public.bank_lines b set invoice_id = iid, client_id = cid, category = 'vente' from jsonb_array_elements(r->'payments') p
      where b.invoice_id is null and b.credit = (p->>'amount')::numeric and abs(b.op_date - (p->>'date')::date) <= 3;
      get diagnostics n = row_count;
      res := jsonb_set(res, '{lignes_releve}', to_jsonb((res->>'lignes_releve')::int + n));
    end if;
    res := jsonb_set(res, array[k], to_jsonb((res->>k)::int + 1));
  end loop;
  perform set_config('import.fv', res::text, false);
end \$\$;
select current_setting('import.fv')::jsonb as factures_vente,
  (select count(*) from public.invoices i where i.legacy_id in (select x->>'legacy_id' from jsonb_array_elements('$json'::jsonb) x) and i.status = 'payee' and i.paid_mad = i.total_mad) as payees_en_entier,
  (select regexp_replace(coalesce(rib, ''), '\D', '', 'g') = '$json'::jsonb->0->>'rib_ancien' from public.company_settings) as rib_ancien_compte;
SQL
    q < "$work/fv.sql" | jq -c '.' || { echo "::error::Import des factures de vente échoué"; exit 1; }
  fi
  rm -rf "$work"
done
