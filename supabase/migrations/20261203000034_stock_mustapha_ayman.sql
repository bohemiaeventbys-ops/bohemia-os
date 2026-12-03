-- =====================================================================
-- BOHEMIA OS : Moustafa (Mustapha) et Ayman peuvent ajouter et modifier
-- les articles du stock / matériel du dépôt (et sortir/rentrer le matériel).
-- Ayman reçoit aussi toutes les cases cochées de Moustafa.
-- La propriétaire reçoit une notification avec les noms trouvés.
-- Rejouable sans risque.
-- =====================================================================
insert into public.employee_permissions (employee_id, permission, granted)
select e.id, p.key, true
from public.employees e
cross join (values ('stock.manage'), ('stock.move'), ('purchases.manage')) as p(key)
where e.status = 'actif'
  and (e.first_name ilike 'mustap%' or e.first_name ilike 'moustap%' or e.first_name ilike 'mustaf%' or e.first_name ilike 'moustaf%' or e.first_name ilike 'ayman%')
  and exists (select 1 from public.permissions where key = p.key)
on conflict (employee_id, permission) do update set granted = true;

insert into public.employee_permissions (employee_id, permission, granted)
select distinct on (a.id, ep.permission) a.id, ep.permission, ep.granted
from public.employees a
join public.employees m on m.status = 'actif'
  and (m.first_name ilike 'mustap%' or m.first_name ilike 'moustap%' or m.first_name ilike 'mustaf%' or m.first_name ilike 'moustaf%')
join public.employee_permissions ep on ep.employee_id = m.id and ep.granted
where a.first_name ilike 'ayman%' and a.status = 'actif'
on conflict (employee_id, permission) do update set granted = true;

insert into public.notifications (recipient_id, kind, title, body, link, dedupe_key)
select o.employee_id, 'info', 'Accès stock donnés',
  coalesce((select 'Peuvent maintenant ajouter des articles au stock : ' || string_agg(e.first_name || coalesce(' ' || e.last_name, ''), ', ')
    from public.employees e where e.status = 'actif'
      and (e.first_name ilike 'mustap%' or e.first_name ilike 'moustap%' or e.first_name ilike 'mustaf%' or e.first_name ilike 'moustaf%' or e.first_name ilike 'ayman%')),
    'Personne trouvé : créez d''abord les comptes de Moustafa et Ayman dans Équipe.'),
  '/equipe', 'acces-stock-3dec'
from public.finance_owner o
on conflict do nothing;
