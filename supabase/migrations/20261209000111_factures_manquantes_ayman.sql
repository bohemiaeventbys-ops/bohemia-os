-- Factures manquantes : accès donné à Ayman (prénom écrit Ayman, Aymane, Aymen, Aiman…) + notification à la propriétaire.
insert into public.employee_permissions (employee_id, permission, granted)
select e.id, 'invoices.missing', true from public.employees e
where e.status = 'actif' and (e.first_name ilike 'aym%' or e.first_name ilike 'aim%' or e.first_name ilike 'eym%' or e.last_name ilike 'aym%')
on conflict (employee_id, permission) do update set granted = true;

insert into public.notifications (recipient_id, kind, title, body, link, dedupe_key)
select o.employee_id, 'info', 'Factures manquantes : accès',
  coalesce((select 'Accès donné à : ' || string_agg(e.first_name || coalesce(' ' || e.last_name, ''), ', ')
    from public.employees e join public.employee_permissions ep on ep.employee_id = e.id
    where ep.permission = 'invoices.missing' and ep.granted and e.status = 'actif'),
    'Personne trouvé : dans Équipe, ouvrez la fiche d''Ayman et cochez « Factures manquantes ».'),
  '/equipe', 'acces-factures-manquantes-9dec'
from public.finance_owner o
on conflict do nothing;
