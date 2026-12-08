-- Profil de Mohamed Serbati, magasinier (Dépôt), avec les accès stock comme Moustafa et Ayman.
-- Le compte de connexion (email + mot de passe) se crée ensuite sur sa fiche, dans Équipe.
insert into public.employees (first_name, last_name, job_title, department_id, role, schedule_id, status)
select 'Mohamed', 'Serbati', 'Magasinier',
  (select id from public.departments where code = 'DEP' limit 1), 'employee',
  (select schedule_id from public.employees where first_name ilike 'ayman%' and schedule_id is not null limit 1), 'actif'
where not exists (select 1 from public.employees where last_name ilike 'serbati%' or first_name ilike '%serbati%');

insert into public.employee_permissions (employee_id, permission, granted)
select e.id, p.key, true
from public.employees e
cross join (values ('stock.manage'), ('stock.move')) as p(key)
where e.last_name ilike 'serbati%' and exists (select 1 from public.permissions where key = p.key)
on conflict (employee_id, permission) do update set granted = true;

-- Pour la propriétaire : les « Mohamed » de l'équipe et s'ils ont déjà un accès
insert into public.notifications (recipient_id, kind, title, body, link, dedupe_key)
select o.employee_id, 'info', 'Profils Mohamed',
  (select string_agg(e.first_name || coalesce(' ' || e.last_name, '') || ' (' || coalesce(e.job_title, '?') || ', '
     || case when e.user_id is null then 'sans accès' else 'accès OK' end || ')', ' ; ')
   from public.employees e where e.first_name ilike 'moham%' and e.status = 'actif'),
  '/equipe', 'profils-mohamed-8dec'
from public.finance_owner o
on conflict do nothing;

do $$ declare n int; m int; begin
  select count(*) into n from public.employees where first_name ilike 'moham%' and status = 'actif';
  select count(*) into m from public.employees where first_name ilike 'moham%' and status = 'actif' and user_id is null;
  raise notice 'Mohamed actifs : %, sans accès : %', n, m;
end $$;
