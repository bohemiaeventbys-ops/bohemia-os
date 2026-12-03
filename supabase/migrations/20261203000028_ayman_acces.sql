-- =====================================================================
-- BOHEMIA OS : Ayman a les mêmes accès que Douae, surtout le stock.
-- Rejouable sans risque. Si Ayman n'a pas encore de compte, rien ne change.
-- =====================================================================

-- 1) Les mêmes cases cochées que Douae
insert into public.employee_permissions (employee_id, permission, granted)
select distinct on (a.id, ep.permission) a.id, ep.permission, ep.granted
from public.employees a
join public.employees d on d.first_name ilike 'doua%' and d.status = 'actif'
join public.employee_permissions ep on ep.employee_id = d.id
where a.first_name ilike 'ayman%' and a.status = 'actif'
on conflict (employee_id, permission) do update set granted = excluded.granted;

-- 2) Le stock (gérer + sortir/rentrer le matériel), les événements, les tâches, le calendrier
insert into public.employee_permissions (employee_id, permission, granted)
select a.id, p.key, true
from public.employees a
cross join (values ('stock.manage'), ('stock.move'), ('events.manage'), ('tasks.create'), ('calendar.view_all'), ('quotes.make')) as p(key)
where a.first_name ilike 'ayman%' and a.status = 'actif'
  and exists (select 1 from public.permissions where key = p.key)
on conflict (employee_id, permission) do update set granted = true;
