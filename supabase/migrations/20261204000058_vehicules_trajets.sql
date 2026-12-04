-- Véhicules : prise et dépôt (4 déc). Le chauffeur note l'heure (automatique), le kilométrage (photo du compteur),
-- le carburant, des photos de l'état ; au dépôt : photo de l'endroit et position GPS.
-- Alertes propriétaire : véhicule pas déposé à 19 h, kilométrage incohérent, problème signalé.
create table if not exists public.vehicle_trips (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicles (id) on delete cascade,
  employee_id uuid not null references public.employees (id) on delete cascade default public.current_employee_id(),
  out_at timestamptz not null default now(),
  out_km int,
  out_fuel text,
  out_photos text[] not null default '{}',
  out_note text,
  in_at timestamptz,
  in_km int,
  in_fuel text,
  in_photos text[] not null default '{}',
  in_lat numeric(9,6),
  in_lng numeric(9,6),
  in_note text,
  problem text,
  km_gap int,                       -- écart avec le dépôt précédent (km non déclarés)
  created_at timestamptz not null default now(),
  constraint trip_km_ok check (in_km is null or out_km is null or in_km >= out_km)
);
create index if not exists vehicle_trips_idx on public.vehicle_trips (vehicle_id, out_at desc);
create index if not exists vehicle_trips_emp_idx on public.vehicle_trips (employee_id, out_at desc);
create unique index if not exists vehicle_trips_one_open on public.vehicle_trips (vehicle_id) where in_at is null;
alter table public.vehicle_trips enable row level security;
drop policy if exists trips_read on public.vehicle_trips;
create policy trips_read on public.vehicle_trips for select to authenticated
  using (employee_id = public.current_employee_id() or public.has_perm('vehicles.manage') or public.has_perm('finance.view'));
drop policy if exists trips_insert on public.vehicle_trips;
create policy trips_insert on public.vehicle_trips for insert to authenticated
  with check (employee_id = public.current_employee_id());
drop policy if exists trips_update on public.vehicle_trips;
create policy trips_update on public.vehicle_trips for update to authenticated
  using (employee_id = public.current_employee_id() or public.has_perm('vehicles.manage'))
  with check (employee_id = public.current_employee_id() or public.has_perm('vehicles.manage'));
drop trigger if exists t_audit on public.vehicle_trips;
create trigger t_audit after insert or update or delete on public.vehicle_trips for each row execute function public.audit_trigger();

create or replace function public.vehicle_trip_alert(p_trip uuid, p_title text, p_body text, p_key text)
returns void language plpgsql security definer set search_path = public as $$
declare o uuid;
begin
  for o in select employee_id from public.finance_owner
           union select ep.employee_id from public.employee_permissions ep join public.employees e on e.id = ep.employee_id
                 where ep.permission = 'vehicles.manage' and ep.granted and e.status = 'actif' loop
    perform public.notify(o, 'vehicule_trajet', p_title, p_body, '/vehicules/' || (select vehicle_id from public.vehicle_trips where id = p_trip) || '#trajets', p_key);
  end loop;
end $$;

create or replace function public.vehicle_trip_after()
returns trigger language plpgsql security definer set search_path = public as $$
declare v public.vehicles; who text; prev int;
begin
  select * into v from public.vehicles where id = new.vehicle_id;
  select first_name into who from public.employees where id = new.employee_id;
  if tg_op = 'INSERT' then
    select in_km into prev from public.vehicle_trips where vehicle_id = new.vehicle_id and in_km is not null and id <> new.id order by in_at desc limit 1;
    prev := coalesce(prev, v.km);
    if new.out_km is not null and prev is not null and abs(new.out_km - prev) > 20 then
      update public.vehicle_trips set km_gap = new.out_km - prev where id = new.id;
      perform public.vehicle_trip_alert(new.id, 'Kilométrage incohérent : ' || v.name,
        who || ' a pris le véhicule à ' || new.out_km || ' km, mais il avait été déposé à ' || prev || ' km (écart ' || (new.out_km - prev) || ' km).', 'trip-km:' || new.id);
    end if;
    if new.out_km is not null then update public.vehicles set km = greatest(coalesce(km, 0), new.out_km) where id = new.vehicle_id; end if;
  end if;
  if new.in_km is not null and (tg_op = 'INSERT' or old.in_km is distinct from new.in_km) then
    update public.vehicles set km = greatest(coalesce(km, 0), new.in_km) where id = new.vehicle_id;
  end if;
  if new.problem is not null and length(trim(new.problem)) > 0 and (tg_op = 'INSERT' or old.problem is distinct from new.problem) then
    perform public.vehicle_trip_alert(new.id, 'Problème signalé : ' || v.name, who || ' : ' || left(new.problem, 200), 'trip-pb:' || new.id || ':' || md5(new.problem));
  end if;
  return new;
end $$;
drop trigger if exists t_after on public.vehicle_trips;
create trigger t_after after insert or update on public.vehicle_trips for each row execute function public.vehicle_trip_after();

-- 19 h : véhicule pas encore déposé
create or replace function public.vehicle_trips_evening()
returns int language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in select t.*, v.name as vname, e.first_name from public.vehicle_trips t join public.vehicles v on v.id = t.vehicle_id join public.employees e on e.id = t.employee_id
           where t.in_at is null loop
    perform public.vehicle_trip_alert(r.id, 'Pas encore déposé : ' || r.vname,
      r.first_name || ' l''a pris à ' || to_char(r.out_at at time zone 'Africa/Casablanca', 'HH24:MI') || ' le ' || to_char(r.out_at at time zone 'Africa/Casablanca', 'DD/MM') || '.',
      'trip-soir:' || r.id || ':' || to_char(now() at time zone 'Africa/Casablanca', 'YYYY-MM-DD'));
    perform public.notify(r.employee_id, 'vehicule_trajet', 'Pensez à déposer le véhicule', r.vname || ' : touchez « Je dépose » avec la photo.', '/vehicule', 'trip-soir-moi:' || r.id || ':' || to_char(now() at time zone 'Africa/Casablanca', 'YYYY-MM-DD'));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.vehicle_trips_evening() from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('bohemia-vehicules-soir') where exists (select 1 from cron.job where jobname = 'bohemia-vehicules-soir');
    perform cron.schedule('bohemia-vehicules-soir', '0 18 * * *', 'select public.vehicle_trips_evening()');  -- 18 h UTC = 19 h Casablanca
  end if;
end $$;
