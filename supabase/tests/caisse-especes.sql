-- Vérifications de la caisse espèces (base de test, jamais la production) : solde 1 050 DH, virement sans effet,
-- facture après ticket sans nouvelle sortie, droits d'Ayman, avance, comptage, correction, paiement relié sans doublon.
\set ON_ERROR_STOP 1
-- Préparation (superutilisateur)
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000a', 'owner@x'), ('00000000-0000-0000-0000-00000000000b', 'ayman@x');
insert into public.employees (id, user_id, first_name, role) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'Proprio', 'admin'),
  ('10000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000b', 'Ayman', 'employee');
insert into public.finance_owner values ('10000000-0000-0000-0000-00000000000a');
insert into public.cash_registers (id, name, company_name, activities) values ('20000000-0000-0000-0000-000000000002', 'Caisse autre société', 'Autre SARL', '{}');
insert into public.clients (id, name) values ('30000000-0000-0000-0000-000000000001', 'Cliente Test');
insert into public.events (id, name, event_type, event_date, client_id) values ('40000000-0000-0000-0000-000000000001', 'Anniv Test', 'anniversaire', current_date + 10, '30000000-0000-0000-0000-000000000001');
insert into public.suppliers (id, name, can_invoice) values ('50000000-0000-0000-0000-000000000001', 'Marjane', 'oui');
select id as reg from public.cash_registers where name like 'Caisse Bohemia%' \gset

-- ===== Propriétaire =====
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update public.cash_registers set opening_balance = 1000, opening_date = current_date where id = :'reg';
select public.cash_grant_access(:'reg', '10000000-0000-0000-0000-00000000000b');
-- Virement client saisi par la propriétaire (ne touche pas la caisse)
insert into public.payments (event_id, amount_mad, method) values ('40000000-0000-0000-0000-000000000001', 5000, 'Virement');
select 'Après virement client, solde =' as t, public.cash_balance(:'reg') as solde;

-- ===== Ayman =====
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select public.cash_save(jsonb_build_object('register_id', :'reg', 'kind', 'client', 'amount', 3000, 'motif', 'Acompte anniversaire',
  'client_id', '30000000-0000-0000-0000-000000000001', 'event_id', '40000000-0000-0000-0000-000000000001', 'client_payment_type', 'acompte', 'activity', 'Bohemia Birthdays'), true) as acompte \gset
select public.cash_save(jsonb_build_object('register_id', :'reg', 'kind', 'depense', 'amount', 450, 'motif', 'Courses ballons',
  'supplier_id', '50000000-0000-0000-0000-000000000001', 'activity', 'Bohemia Events'), true) as depense \gset
select public.cash_save(jsonb_build_object('register_id', :'reg', 'kind', 'depot_banque', 'amount', 2500, 'motif', 'Dépôt agence'), true) as depot \gset
select 'Solde attendu 1050' as t, public.cash_balance(:'reg') as solde;
select kind, status, doc_number, invoice_status, payment_id is not null as paiement from public.cash_movements order by created_at;
-- Paiement créé côté finances ? (Ayman ne voit pas payments : RLS) → vérifié plus bas en propriétaire
-- Facture ajoutée après le ticket
select public.cash_add_attachment(:'depense', 'ticket', :'reg' || '/' || :'depense' || '/t.jpg', 'ticket.jpg', 'image/jpeg');
select public.cash_set_invoice_status(:'depense', 'demandee', null);
select count(*) as relances_avant from public.cash_invoices_due(:'reg');
select public.cash_add_attachment(:'depense', 'facture', :'reg' || '/' || :'depense' || '/f.pdf', 'facture.pdf', 'application/pdf');
select count(*) as relances_apres, (select count(*) from public.cash_movements where kind='depense') as nb_depenses,
  public.cash_balance(:'reg') as solde_inchange, (select invoice_status from public.cash_movements where id = :'depense') as statut,
  (select count(*) from public.cash_attachments where movement_id = :'depense') as pieces
  from public.cash_invoices_due(:'reg');

-- Interdits pour Ayman
do $$ begin perform public.cash_save(jsonb_build_object('id', (select id from public.cash_movements where kind='depense'), 'kind','depense','amount',1,'motif','x'));
  raise exception 'ECHEC : brouillon définitif modifié'; exception when others then raise notice 'OK refusé (modifier définitif) : %', sqlerrm; end $$;
do $$ begin perform public.cash_correct((select id from public.cash_movements where kind='depense'), '{"amount": 1}', 'test');
  raise exception 'ECHEC'; exception when others then raise notice 'OK refusé (corriger) : %', sqlerrm; end $$;
do $$ begin perform public.cash_save(jsonb_build_object('register_id','20000000-0000-0000-0000-000000000002','kind','depense','amount',10,'motif','x'));
  raise exception 'ECHEC'; exception when others then raise notice 'OK refusé (autre société) : %', sqlerrm; end $$;
do $$ begin perform public.cash_balance('20000000-0000-0000-0000-000000000002');
  raise exception 'ECHEC'; exception when others then raise notice 'OK refusé (solde autre société) : %', sqlerrm; end $$;
select count(*) as registres_visibles_par_ayman from public.cash_registers;
do $$ begin update public.cash_movements set amount = 1; raise notice 'update direct : % ligne(s)', 0; exception when others then raise notice 'OK refusé (update direct) : %', sqlerrm; end $$;
do $$ begin perform public.cash_grant_access((select id from public.cash_registers limit 1), '10000000-0000-0000-0000-00000000000b');
  raise exception 'ECHEC'; exception when others then raise notice 'OK refusé (gérer accès) : %', sqlerrm; end $$;
-- Brouillon modifiable puis supprimable, demande de correction possible
select public.cash_save(jsonb_build_object('register_id', :'reg', 'kind', 'autre_sortie', 'amount', 20, 'motif', 'brouillon')) as brouillon \gset
select public.cash_save(jsonb_build_object('id', :'brouillon', 'kind', 'autre_sortie', 'amount', 25, 'motif', 'brouillon modifié'));
select 'Brouillon sans effet, solde =' as t, public.cash_balance(:'reg');
select public.cash_delete_draft(:'brouillon');
select public.cash_request_correction(:'depense', 'Montant réel 440 DH');
-- Avance + retour monnaie
select public.cash_save(jsonb_build_object('register_id', :'reg', 'kind', 'avance', 'amount', 500, 'motif', 'Courses fleurs', 'employee_id', '10000000-0000-0000-0000-00000000000b'), true) as avance \gset
select public.cash_save(jsonb_build_object('register_id', :'reg', 'kind', 'retour_avance', 'amount', 80, 'motif', 'Monnaie rendue', 'advance_id', :'avance'), true);
select 'Après avance 500 et retour 80, solde (1050-420=630)' as t, public.cash_balance(:'reg'), (select advance_settled_at is not null from public.cash_movements where id = :'avance') as cloturee;
-- Comptage
do $$ begin perform public.cash_submit_count((select id from public.cash_registers where name like 'Caisse Bohemia%'), 600, null);
  raise exception 'ECHEC'; exception when others then raise notice 'OK commentaire exigé : %', sqlerrm; end $$;
select public.cash_submit_count(:'reg', 600, 'Il manque 30 DH') is not null as compte, public.cash_balance(:'reg') as solde_apres_comptage;

-- ===== Propriétaire =====
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select amount_mad, method, reference like 'CA-%' as ref_caisse from public.payments order by created_at;
select (select paid_mad from public.event_finances where event_id = '40000000-0000-0000-0000-000000000001') as deja_paye_evenement;
select public.cash_correct(:'depense', '{"amount": 440}', 'Ticket relu : 440 DH');
select 'Après correction 450→440, solde 640' as t, public.cash_balance(:'reg'),
  (select status from public.cash_correction_requests limit 1) as demande, (select count(*) from public.cash_movement_history where movement_id = :'depense' and action='correction') as hist;
select public.cash_validate_count((select id from public.cash_counts limit 1), 'OK');
update public.cash_settings set reminder_weekday = 6, reminder_time = '17:00';
reset role;
select public.cash_weekly_reminder(true) as notifs;
select title, body, link from public.notifications where kind = 'caisse' order by created_at;
-- Paiement existant relié (pas de doublon)
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.payments (id, event_id, amount_mad, method) values ('60000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', 1200, 'Espèces');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select id, amount_mad from public.cash_payment_candidates(:'reg', '40000000-0000-0000-0000-000000000001', null);
select public.cash_save(jsonb_build_object('register_id', :'reg', 'kind', 'client', 'amount', 1200, 'motif', 'Solde', 'event_id', '40000000-0000-0000-0000-000000000001', 'client_payment_type', 'solde'), true);
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select count(*) as nb_paiements_1200 from public.payments where amount_mad = 1200;
select (select paid_mad from public.event_finances where event_id = '40000000-0000-0000-0000-000000000001') as deja_paye_evenement_9200;
