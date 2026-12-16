-- 16 déc : accès de Yassine El Idrissi (dépôt) demandé par la propriétaire.
-- Fiche employé si elle n'existe pas encore, puis accès stock + chargement (voir les événements est ouvert à tous).
-- Aucun montant ni donnée perso : ces permissions ne les montrent pas.
insert into public.employees (first_name, last_name, job_title, department_id, role, schedule_id, status)
select 'Yassine', 'El Idrissi', 'Magasinier',
  (select id from public.departments where code = 'DEP' limit 1), 'employee',
  (select schedule_id from public.employees where first_name ilike 'ayman%' and schedule_id is not null limit 1), 'actif'
where not exists (select 1 from public.employees where first_name ilike 'yassine%' and status = 'actif');

insert into public.employee_permissions (employee_id, permission, granted)
select e.id, p.key, true
from public.employees e
cross join (values ('stock.move'), ('stock.manage')) as p(key)
where e.first_name ilike 'yassine%' and e.status = 'actif'
  and e.role = 'employee'
  and exists (select 1 from public.permissions where key = p.key)
on conflict (employee_id, permission) do update set granted = true;

insert into public.notifications (recipient_id, kind, title, body, link, dedupe_key)
select o.employee_id, 'info', '📦 Accès dépôt donné à Yassine',
  (select string_agg(e.first_name || coalesce(' ' || e.last_name, '') || ' : '
     || case when e.user_id is null then 'il reste à créer son compte (sa fiche → Créer l''accès)' else 'compte OK' end, ' ; ')
   from public.employees e where e.first_name ilike 'yassine%' and e.status = 'actif'),
  '/equipe', 'acces-yassine-16dec'
from public.finance_owner o
on conflict do nothing;
