-- 14 déc : « jours spéciaux » du pointage = horaire d'un jour précis qui remplace l'horaire habituel,
-- pour tout le monde (employee_id null) ou pour une personne (prioritaire). Heures vides = jour de repos.
create table if not exists public.schedule_overrides (
  id uuid primary key default gen_random_uuid(),
  work_date date not null,
  employee_id uuid references public.employees (id) on delete cascade,
  start_t time,
  end_t time,
  reason text not null default '',
  created_at timestamptz not null default now(),
  check ((start_t is null and end_t is null) or (start_t is not null and end_t is not null and end_t > start_t))
);
create unique index if not exists schedule_overrides_uniq on public.schedule_overrides (work_date, coalesce(employee_id, '00000000-0000-0000-0000-000000000000'::uuid));
alter table public.schedule_overrides enable row level security;
drop policy if exists schedule_overrides_read on public.schedule_overrides;
create policy schedule_overrides_read on public.schedule_overrides for select to authenticated using (true);
drop policy if exists schedule_overrides_write on public.schedule_overrides;
create policy schedule_overrides_write on public.schedule_overrides for all to authenticated
  using ((select public.has_perm('settings.manage'))) with check ((select public.has_perm('settings.manage')));

create or replace function public.scheduled_hours(p_employee uuid, p_date date, out start_t time, out end_t time, out grace int)
language plpgsql stable security definer set search_path = public as $$
declare
  s public.work_schedules;
  d jsonb;
  o public.schedule_overrides;
begin
  select ws.* into s from public.employees e
  left join public.work_schedules ws on ws.id = e.schedule_id
  where e.id = p_employee;
  if s.id is null then
    select * into s from public.work_schedules where is_default limit 1;
  end if;
  grace := coalesce(s.grace_minutes, 10);
  -- jour spécial : celui de la personne d'abord, sinon celui de tout le monde
  select * into o from public.schedule_overrides x
  where x.work_date = p_date and (x.employee_id = p_employee or x.employee_id is null)
  order by (x.employee_id is null) limit 1;
  if o.id is not null then
    start_t := o.start_t; end_t := o.end_t;
    return;
  end if;
  if s.id is null then return; end if;
  d := s.days -> extract(isodow from p_date)::int::text;
  if d is null or d ->> 'start' is null then return; end if;
  start_t := (d ->> 'start')::time;
  end_t := (d ->> 'end')::time;
end $$;

-- Demande de la propriétaire (14 déc) : samedi 12 et dimanche 13 travaillés → lundi 14 offert à tous ;
-- mardi 15 : Khaoula et Ayman à 9 h (ils n'ont pas travaillé dimanche), tous les autres à 12 h.
insert into public.schedule_overrides (work_date, employee_id, start_t, end_t, reason)
values ('2026-12-14', null, null, null, 'Jour offert (week-end travaillé)'),
       ('2026-12-15', null, '12:00', '18:00', 'Début à 12 h (week-end travaillé)')
on conflict do nothing;
do $$
declare v_n text; v_id uuid; v_c int;
begin
  foreach v_n in array array['khaoula', 'ayman'] loop
    select count(*), min(id::text)::uuid into v_c, v_id from public.employees
    where status = 'actif' and lower(first_name) like v_n || '%';
    if v_c = 1 then
      insert into public.schedule_overrides (work_date, employee_id, start_t, end_t, reason)
      values ('2026-12-15', v_id, '09:00', '18:00', 'Début à 9 h (pas travaillé dimanche)') on conflict do nothing;
    else
      raise notice 'Jour spécial 15 déc : % trouvé(s) pour %', v_c, v_n;
    end if;
  end loop;
end $$;
-- synthèses déjà calculées pour ces jours : on les recalcule
select public.recompute_attendance_day(a.employee_id, a.work_date)
from public.attendance_days a where a.work_date in ('2026-12-14', '2026-12-15');
