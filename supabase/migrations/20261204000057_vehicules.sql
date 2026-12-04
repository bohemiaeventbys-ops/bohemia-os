-- =====================================================================
-- BOHEMIA OS : Véhicules (4 déc, demandé par la propriétaire)
-- - fiche véhicule : immatriculation, chauffeur, kilométrage, échéances
--   (assurance, visite technique, vidange) avec rappels
-- - documents scannés (carte grise, assurance, autorisations…) : stockage « vehicle-docs »
-- - historique : réparations, vidanges, visites, gasoil (recharges carte Afriquia) avec facture
-- - les MONTANTS sont dans une table à part, visible par la propriétaire seule
-- Rejouable.
-- =====================================================================
insert into public.permissions (key, label, module, sort_order)
values ('vehicles.manage', 'Gérer les véhicules (documents, entretien, gasoil)', 'Véhicules', 10)
on conflict (key) do nothing;
insert into public.employee_permissions (employee_id, permission, granted)
select id, 'vehicles.manage', true from public.employees where status = 'actif' and first_name ilike 'ayoub%'
on conflict (employee_id, permission) do nothing;

create table if not exists public.vehicles (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),     -- ex. Renault Master
  plate text,
  year int,
  km int,
  driver_id uuid references public.employees (id) on delete set null,
  insurance_until date,
  tech_visit_last date,
  tech_visit_next date,
  oil_last date,
  oil_last_km int,
  oil_next date,
  oil_next_km int,
  notes text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.vehicles enable row level security;
drop policy if exists vehicles_read on public.vehicles;
create policy vehicles_read on public.vehicles for select to authenticated using (true);
drop policy if exists vehicles_write on public.vehicles;
create policy vehicles_write on public.vehicles for all to authenticated
  using (public.has_perm('vehicles.manage') or public.has_perm('finance.view'))
  with check (public.has_perm('vehicles.manage') or public.has_perm('finance.view'));
drop trigger if exists t_touch on public.vehicles;
create trigger t_touch before update on public.vehicles for each row execute function public.touch_updated_at();
drop trigger if exists t_audit on public.vehicles;
create trigger t_audit after insert or update or delete on public.vehicles for each row execute function public.audit_trigger();

create table if not exists public.vehicle_logs (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicles (id) on delete cascade,
  kind text not null check (kind in ('gasoil', 'vidange', 'visite', 'reparation', 'assurance', 'autre')),
  log_date date not null default (now() at time zone 'Africa/Casablanca')::date,
  km int,
  liters numeric(8,2),
  description text,
  file_path text,                                   -- facture / ticket (photo ou PDF)
  created_by uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now()
);
create index if not exists vehicle_logs_idx on public.vehicle_logs (vehicle_id, log_date desc);
alter table public.vehicle_logs enable row level security;
drop policy if exists vehicle_logs_rw on public.vehicle_logs;
create policy vehicle_logs_rw on public.vehicle_logs for all to authenticated
  using (public.has_perm('vehicles.manage') or public.has_perm('finance.view'))
  with check (public.has_perm('vehicles.manage') or public.has_perm('finance.view'));
drop trigger if exists t_audit on public.vehicle_logs;
create trigger t_audit after insert or update or delete on public.vehicle_logs for each row execute function public.audit_trigger();

-- Montants : propriétaire seule
create table if not exists public.vehicle_log_amounts (
  log_id uuid primary key references public.vehicle_logs (id) on delete cascade,
  amount_mad numeric(12,2) not null check (amount_mad >= 0)
);
alter table public.vehicle_log_amounts enable row level security;
drop policy if exists vehicle_log_amounts_owner on public.vehicle_log_amounts;
create policy vehicle_log_amounts_owner on public.vehicle_log_amounts for all to authenticated
  using (public.has_perm('finance.view')) with check (public.has_perm('finance.view'));

-- Une vidange / visite / assurance enregistrée met à jour les échéances du véhicule
create or replace function public.vehicle_log_after()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.km is not null then
    update public.vehicles set km = greatest(coalesce(km, 0), new.km) where id = new.vehicle_id;
  end if;
  if new.kind = 'vidange' then
    update public.vehicles set oil_last = new.log_date, oil_last_km = coalesce(new.km, oil_last_km),
      oil_next = (new.log_date + interval '6 months')::date,
      oil_next_km = case when new.km is not null then new.km + 10000 else oil_next_km end
    where id = new.vehicle_id and (oil_last is null or oil_last <= new.log_date);
  elsif new.kind = 'visite' then
    update public.vehicles set tech_visit_last = new.log_date, tech_visit_next = (new.log_date + interval '1 year')::date
    where id = new.vehicle_id and (tech_visit_last is null or tech_visit_last <= new.log_date);
  end if;
  return new;
end $$;
drop trigger if exists t_after on public.vehicle_logs;
create trigger t_after after insert on public.vehicle_logs for each row execute function public.vehicle_log_after();

-- Rappels (chaque matin) : assurance, visite technique, vidange dans 15 jours ou dépassées
create or replace function public.vehicle_alerts()
returns int language plpgsql security definer set search_path = public as $$
declare v record; t date := (now() at time zone 'Africa/Casablanca')::date; w record; n int := 0; v_to uuid;
begin
  for v in select * from public.vehicles where is_active loop
    for w in select * from (values
        ('Assurance', v.insurance_until), ('Visite technique', v.tech_visit_next), ('Vidange', v.oil_next)) x(label, due)
      where due is not null and due <= t + 15 loop
      for v_to in select employee_id from public.finance_owner
                  union select ep.employee_id from public.employee_permissions ep join public.employees e on e.id = ep.employee_id
                        where ep.permission = 'vehicles.manage' and ep.granted and e.status = 'actif'
                  union select v.driver_id where v.driver_id is not null loop
        perform public.notify(v_to, 'vehicule', w.label || ' : ' || v.name || coalesce(' (' || v.plate || ')', ''),
          case when w.due < t then 'Dépassée depuis le ' || to_char(w.due, 'DD/MM/YYYY') || ' !' else 'À faire avant le ' || to_char(w.due, 'DD/MM/YYYY') || '.' end,
          '/vehicules/' || v.id, 'vehicule:' || v.id || ':' || w.label || ':' || w.due);
      end loop;
      n := n + 1;
    end loop;
    if v.oil_next_km is not null and v.km is not null and v.km >= v.oil_next_km - 500 then
      for v_to in select employee_id from public.finance_owner union select v.driver_id where v.driver_id is not null loop
        perform public.notify(v_to, 'vehicule', 'Vidange : ' || v.name, 'Kilométrage ' || v.km || ' km, vidange prévue à ' || v.oil_next_km || ' km.',
          '/vehicules/' || v.id, 'vehicule-km:' || v.id || ':' || v.oil_next_km);
      end loop;
    end if;
  end loop;
  return n;
end $$;
revoke execute on function public.vehicle_alerts() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('bohemia-vehicules') where exists (select 1 from cron.job where jobname = 'bohemia-vehicules');
    perform cron.schedule('bohemia-vehicules', '0 7 * * *', 'select public.vehicle_alerts()');
  end if;
end $$;
