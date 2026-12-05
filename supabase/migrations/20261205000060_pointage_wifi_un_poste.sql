-- Pointage : wifi du bureau obligatoire, un ordinateur = une seule personne.
alter table public.company_settings add column if not exists office_ips text[] not null default '{}';
alter table public.kiosk_devices add column if not exists employee_id uuid references public.employees (id) on delete set null;
create unique index if not exists kiosk_devices_one_per_employee on public.kiosk_devices (employee_id) where employee_id is not null and is_active;

create or replace function public.kiosk_punch(p_token text, p_employee uuid, p_pin text, p_kind public.punch_kind, p_ip text default null,
  p_motif text default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_kiosk public.kiosk_devices;
  v_pin public.employee_pins;
  v_last public.punch_kind;
  v_today date := public.local_today();
  v_now timestamptz := now();
  v_day public.attendance_days;
  v_emp public.employees;
  v_local time := (now() at time zone 'Africa/Casablanca')::time;
  v_ws public.work_schedules;
  v_ips text[];
begin
  select * into v_kiosk from public.kiosk_devices
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and is_active;
  if v_kiosk.id is null then
    return jsonb_build_object('ok', false, 'error', 'Ce poste n''est pas autorisé pour le pointage.');
  end if;
  if v_kiosk.allowed_ip is not null and coalesce(p_ip, '') <> v_kiosk.allowed_ip then
    return jsonb_build_object('ok', false, 'error', 'Pointage refusé : réseau non autorisé.');
  end if;
  -- Wifi du bureau obligatoire
  select office_ips into v_ips from public.company_settings limit 1;
  if coalesce(array_length(v_ips, 1), 0) > 0 and not (coalesce(p_ip, '') = any (v_ips)) then
    return jsonb_build_object('ok', false, 'error', 'Pointage refusé : connectez-vous au wifi du bureau.');
  end if;
  -- Un ordinateur = une seule personne
  if v_kiosk.employee_id is not null and v_kiosk.employee_id <> p_employee then
    return jsonb_build_object('ok', false, 'error', 'Cet ordinateur est celui de ' ||
      coalesce((select first_name from public.employees where id = v_kiosk.employee_id), 'un collègue') || '. Pointez sur votre ordinateur.');
  end if;
  if exists (select 1 from public.kiosk_devices k where k.employee_id = p_employee and k.is_active and k.id <> v_kiosk.id) then
    return jsonb_build_object('ok', false, 'error', 'Pointez depuis votre ordinateur habituel.');
  end if;

  select * into v_emp from public.employees where id = p_employee and status = 'actif';
  if v_emp.id is null then
    return jsonb_build_object('ok', false, 'error', 'Employé introuvable ou inactif.');
  end if;

  select * into v_pin from public.employee_pins where employee_id = p_employee for update;
  if v_pin.employee_id is null then
    return jsonb_build_object('ok', false, 'error', 'Aucun code PIN défini. Contactez la direction.');
  end if;
  if v_pin.locked_until is not null and v_pin.locked_until > v_now then
    return jsonb_build_object('ok', false, 'error', 'Trop de tentatives. Réessayez dans quelques minutes.');
  end if;
  if extensions.crypt(p_pin, v_pin.pin_hash) <> v_pin.pin_hash then
    update public.employee_pins set
      failed_attempts = failed_attempts + 1,
      locked_until = case when failed_attempts + 1 >= 5 then v_now + interval '5 minutes' else null end
    where employee_id = p_employee;
    return jsonb_build_object('ok', false, 'error', 'Code PIN incorrect.');
  end if;
  update public.employee_pins set failed_attempts = 0, locked_until = null where employee_id = p_employee;
  if v_kiosk.employee_id is null then
    update public.kiosk_devices set employee_id = p_employee where id = v_kiosk.id;
  end if;

  select kind into v_last from public.time_punches
  where employee_id = p_employee and work_date = v_today and not voided
  order by punched_at desc limit 1;

  if p_kind = 'arrivee' and v_last is not null then
    return jsonb_build_object('ok', false, 'error', 'Arrivée déjà enregistrée aujourd''hui.');
  elsif p_kind = 'sortie' and (v_last is null or v_last not in ('arrivee', 'retour')) then
    return jsonb_build_object('ok', false, 'error', 'Vous devez être présent pour déclarer une sortie.');
  elsif p_kind = 'retour' and (v_last is distinct from 'sortie') then
    return jsonb_build_object('ok', false, 'error', 'Aucune sortie en cours.');
  elsif p_kind = 'depart' and (v_last is null or v_last not in ('arrivee', 'retour')) then
    return jsonb_build_object('ok', false, 'error', case when v_last = 'depart' then 'Départ déjà enregistré.' when v_last = 'sortie' then 'Pointez votre retour avant le départ.' else 'Aucune arrivée enregistrée aujourd''hui.' end);
  end if;

  -- Sortie : motif obligatoire ; la pause (1 h) se prend seulement dans la plage autorisée (ni en début ni en fin de journée)
  if p_kind = 'sortie' then
    if p_motif is null or p_motif not in ('pause', 'achat', 'deplacement', 'visite_client', 'autre') then
      return jsonb_build_object('ok', false, 'error', 'Choisissez le motif de la sortie.');
    end if;
    if p_motif = 'pause' then
      select * into v_ws from public.work_schedules where is_default limit 1;
      if v_local < coalesce(v_ws.break_from, '11:00'::time) or v_local > coalesce(v_ws.break_to, '15:00'::time) then
        return jsonb_build_object('ok', false, 'error', format('La pause se prend entre %s et %s.',
          to_char(coalesce(v_ws.break_from, '11:00'::time), 'HH24"h"MI'), to_char(coalesce(v_ws.break_to, '15:00'::time), 'HH24"h"MI')));
      end if;
      if exists (select 1 from public.time_punches where employee_id = p_employee and work_date = v_today and not voided and kind = 'sortie' and motif = 'pause') then
        return jsonb_build_object('ok', false, 'error', 'Pause déjà prise aujourd''hui.');
      end if;
    end if;
  end if;

  insert into public.time_punches (employee_id, work_date, kind, punched_at, source, kiosk_id, motif, note)
  values (p_employee, v_today, p_kind, v_now, 'kiosque', v_kiosk.id,
    case when p_kind = 'sortie' then p_motif end, case when p_kind = 'sortie' then nullif(trim(left(p_note, 200)), '') end);

  perform public.recompute_attendance_day(p_employee, v_today);
  select * into v_day from public.attendance_days where employee_id = p_employee and work_date = v_today;

  return jsonb_build_object(
    'ok', true,
    'employee', trim(v_emp.first_name || ' ' || v_emp.last_name),
    'kind', p_kind,
    'at', v_now,
    'status', v_day.status,
    'late_minutes', v_day.late_minutes,
    'worked_minutes', v_day.worked_minutes,
    'overtime_minutes', v_day.overtime_minutes
  );
end $$;
revoke execute on function public.kiosk_punch(text, uuid, text, public.punch_kind, text, text, text) from public, anon, authenticated;
grant execute on function public.kiosk_punch(text, uuid, text, public.punch_kind, text, text, text) to service_role;

-- Kiosque lié à une personne : n'afficher qu'elle
create or replace function public.kiosk_employees(p_token text)
returns table (id uuid, first_name text, last_name text, photo_path text, department text, last_kind public.punch_kind, has_pin boolean)
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_kiosk public.kiosk_devices;
begin
  select * into v_kiosk from public.kiosk_devices k
  where k.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and k.is_active;
  if v_kiosk.id is null then raise exception 'KIOSQUE_NON_AUTORISE'; end if;
  update public.kiosk_devices set last_seen_at = now() where kiosk_devices.id = v_kiosk.id;
  return query
    select e.id, e.first_name, e.last_name, e.photo_path, d.name,
      (select tp.kind from public.time_punches tp
        where tp.employee_id = e.id and tp.work_date = public.local_today() and not tp.voided
        order by tp.punched_at desc limit 1),
      exists (select 1 from public.employee_pins ep where ep.employee_id = e.id)
    from public.employees e
    left join public.departments d on d.id = e.department_id
    where e.status = 'actif'
      and (v_kiosk.employee_id is null or e.id = v_kiosk.employee_id)
      and (v_kiosk.employee_id is not null or not exists (select 1 from public.kiosk_devices k2 where k2.employee_id = e.id and k2.is_active))
    order by e.first_name, e.last_name;
end $$;
revoke execute on function public.kiosk_employees(text) from public, anon, authenticated;
grant execute on function public.kiosk_employees(text) to service_role;
