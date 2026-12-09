-- Magasiniers : accès à la page « Magasin » (événements + matériel en grand, Valider le chargement, Installé).
-- 1) Profil de Mohamed Serbati (magasinier) s'il n'existe pas encore (reprend la PR 22).
insert into public.employees (first_name, last_name, job_title, department_id, role, schedule_id, status)
select 'Mohamed', 'Serbati', 'Magasinier',
  (select id from public.departments where code = 'DEP' limit 1), 'employee',
  (select schedule_id from public.employees where first_name ilike 'ayman%' and schedule_id is not null limit 1), 'actif'
where not exists (select 1 from public.employees where last_name ilike 'serbati%' or first_name ilike '%serbati%');

-- 2) Les deux Mohamed (et tout magasinier) : accès dépôt (stock.move) = voir les événements avec leur matériel,
--    valider le chargement, marquer « Installé ». Aucun montant n'est affiché sur ces pages.
insert into public.employee_permissions (employee_id, permission, granted)
select e.id, 'stock.move', true
from public.employees e
where e.status = 'actif'
  and (e.first_name ilike 'moham%' or e.job_title ilike '%magasin%')
  and exists (select 1 from public.permissions where key = 'stock.move')
on conflict (employee_id, permission) do update set granted = true;

-- 3) Pour la propriétaire : qui a reçu l'accès, et s'il a déjà un compte de connexion.
insert into public.notifications (recipient_id, kind, title, body, link, dedupe_key)
select o.employee_id, 'info', '📦 Accès Magasin donné',
  (select string_agg(e.first_name || coalesce(' ' || e.last_name, '') || ' ('
     || case when e.user_id is null then 'pas encore de compte : Équipe → sa fiche → Créer l''accès' else 'compte OK' end || ')', ' ; ')
   from public.employees e where e.status = 'actif' and (e.first_name ilike 'moham%' or e.job_title ilike '%magasin%')),
  '/equipe', 'acces-magasin-9dec'
from public.finance_owner o
on conflict do nothing;
