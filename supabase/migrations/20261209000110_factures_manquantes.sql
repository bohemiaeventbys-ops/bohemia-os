-- Factures manquantes : Ayman peut voir les paiements sans facture (achat) et les virements reçus
-- sans facture (vente), joindre la facture et corriger le nom. Rien d'autre de la compta.
insert into public.permissions (key, label, module, sort_order)
values ('invoices.missing', 'Factures manquantes : voir et joindre', 'finance', 95)
on conflict (key) do update set label = excluded.label;

insert into public.employee_permissions (employee_id, permission, granted)
select e.id, 'invoices.missing', true from public.employees e
where e.status = 'actif' and e.first_name ilike 'ayman%'
on conflict (employee_id, permission) do update set granted = true;

alter table public.bank_lines add column if not exists invoice_file text;
