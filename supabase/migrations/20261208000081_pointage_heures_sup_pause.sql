-- BOHEMIA OS : pointage (8 déc)
-- 1. Heures et minutes supplémentaires : on compte l'heure RÉELLE d'arrivée et de départ.
--    Heures sup. = temps travaillé avant l'heure de début prévue + après l'heure de fin prévue (ex. départ 19h10 = 1 h 10).
--    Jour sans horaire prévu (dimanche…) : tout le temps travaillé compte en heures sup.
-- 2. Pause flexible : l'employé peut la couper (ex. 30 min puis 30 min), à l'heure qu'il veut dans la plage autorisée,
--    sans dépasser 1 h au total par jour.

-- Minutes de pause déjà prises aujourd'hui (pause en cours comprise)
create or replace function public.pause_minutes_taken(p_employee uuid, p_date date)
returns int language plpgsql stable security definer set search_path = public as $$
declare p record; v_open timestamptz; v_total numeric := 0;
begin
  for p in select kind, punched_at, motif from public.time_punches
           where employee_id = p_employee and work_date = p_date and not voided order by punched_at loop
    if p.kind = 'sortie' and p.motif = 'pause' then v_open := p.punched_at;
    elsif v_open is not null and p.kind in ('retour', 'depart', 'arrivee') then
      v_total := v_total + extract(epoch from (p.punched_at - v_open)) / 60; v_open := null;
    end if;
  end loop;
  if v_open is not null then v_total := v_total + extract(epoch from (now() - v_open)) / 60; end if;
  return ceil(v_total)::int;
end $$;
revoke execute on function public.pause_minutes_taken(uuid, date) from public, anon;
grant execute on function public.pause_minutes_taken(uuid, date) to authenticated, service_role;

create or replace function public.recompute_attendance_day(p_employee uuid, p_date date)
returns void language plpgsql security definer set search_path = public as $$
declare
  sh record;
  p record;
  v_first timestamptz;
  v_last_out timestamptz;
  v_last_kind public.punch_kind;
  v_open timestamptz;
  v_worked int := 0;
  v_late int := 0;
  v_sched_start timestamptz;
  v_sched_minutes int := 0;
  v_status public.day_status;
  v_existing public.attendance_days;
  v_over int := 0;
  v_s timestamptz;
  v_e timestamptz;
begin
  select * into sh from public.scheduled_hours(p_employee, p_date);
  if sh.start_t is not null then
    v_s := (p_date + sh.start_t) at time zone 'Africa/Casablanca';
    v_e := (p_date + sh.end_t) at time zone 'Africa/Casablanca';
  end if;
  select * into v_existing from public.attendance_days where employee_id = p_employee and work_date = p_date;

  for p in
    select kind, punched_at, motif from public.time_punches
    where employee_id = p_employee and work_date = p_date and not voided
    order by punched_at
  loop
    if p.kind in ('arrivee', 'retour') then
      if v_first is null then v_first := p.punched_at; end if;
      if v_open is null then v_open := p.punched_at; end if;
    elsif p.kind = 'sortie' and coalesce(p.motif, 'pause') <> 'pause' and v_open is not null then
      -- sortie pour le travail (achat, déplacement, visite client…) : le temps dehors compte, on ne ferme pas
      null;
    elsif p.kind in ('sortie', 'depart') and v_open is not null then
      v_worked := v_worked + floor(extract(epoch from (p.punched_at - v_open)) / 60)::int;
      -- heures sup. = temps travaillé avant le début ou après la fin prévue (jour sans horaire : tout compte)
      if v_s is null then
        v_over := v_over + floor(extract(epoch from (p.punched_at - v_open)) / 60)::int;
      else
        v_over := v_over
          + floor(greatest(0, extract(epoch from (least(p.punched_at, v_s) - v_open))) / 60)::int
          + floor(greatest(0, extract(epoch from (p.punched_at - greatest(v_open, v_e)))) / 60)::int;
      end if;
      v_open := null;
      if p.kind = 'depart' then v_last_out := p.punched_at; end if;
    end if;
    v_last_kind := p.kind;
  end loop;

  -- aucun pointage valide : on supprime la synthèse sauf statut manuel
  if v_first is null then
    if v_existing.manual_status then
      update public.attendance_days set first_in = null, last_out = null, worked_minutes = 0,
        late_minutes = 0, overtime_minutes = 0, updated_at = now()
      where employee_id = p_employee and work_date = p_date;
    else
      delete from public.attendance_days where employee_id = p_employee and work_date = p_date;
    end if;
    return;
  end if;

  if sh.start_t is not null then
    v_sched_start := (p_date + sh.start_t) at time zone 'Africa/Casablanca';
    v_late := greatest(0, floor(extract(epoch from (v_first - v_sched_start)) / 60)::int);
    if v_late <= coalesce(sh.grace, 0) then v_late := 0; end if;
    v_sched_minutes := floor(extract(epoch from (sh.end_t - sh.start_t)) / 60)::int
      - case when extract(epoch from (sh.end_t - sh.start_t)) > 6 * 3600 then coalesce((select break_minutes from public.work_schedules where is_default limit 1), 60) else 0 end;
  end if;

  v_status := case
    when v_last_kind = 'depart' then 'journee_terminee'
    when v_last_kind = 'sortie' then 'sortie_autorisee'
    when v_late > 0 then 'en_retard'
    else 'a_l_heure'
  end;

  insert into public.attendance_days as a (employee_id, work_date, scheduled_start, scheduled_end, first_in, last_out,
    status, late_minutes, worked_minutes, overtime_minutes, updated_at)
  values (p_employee, p_date, sh.start_t, sh.end_t, v_first, v_last_out, v_status, v_late, v_worked,
    v_over, now())
  on conflict (employee_id, work_date) do update set
    scheduled_start = excluded.scheduled_start,
    scheduled_end = excluded.scheduled_end,
    first_in = excluded.first_in,
    last_out = excluded.last_out,
    status = case when a.manual_status then a.status else excluded.status end,
    late_minutes = excluded.late_minutes,
    worked_minutes = excluded.worked_minutes,
    overtime_minutes = excluded.overtime_minutes,
    updated_at = now();
end $$;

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
      -- La pause peut être coupée (ex. 30 min + 30 min) : refusée seulement si tout le temps de pause est déjà pris
      if public.pause_minutes_taken(p_employee, v_today) >= coalesce(v_ws.break_minutes, 60) then
        return jsonb_build_object('ok', false, 'error', format('Pause déjà prise aujourd''hui (%s min au total).', coalesce(v_ws.break_minutes, 60)));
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
    'overtime_minutes', v_day.overtime_minutes,
    'pause_left', greatest(0, coalesce((select break_minutes from public.work_schedules where is_default limit 1), 60) - public.pause_minutes_taken(p_employee, v_today))
  );
end $$;
revoke execute on function public.kiosk_punch(text, uuid, text, public.punch_kind, text, text, text) from public, anon, authenticated;
grant execute on function public.kiosk_punch(text, uuid, text, public.punch_kind, text, text, text) to service_role;

create or replace function public.self_punch(p_employee uuid, p_kind public.punch_kind, p_ip text, p_motif text default null)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_last public.punch_kind;
  v_today date := public.local_today();
  v_now timestamptz := now();
  v_day public.attendance_days;
  v_emp public.employees;
  v_local time := (now() at time zone 'Africa/Casablanca')::time;
  v_ws public.work_schedules;
  v_ips text[];
begin
  select * into v_emp from public.employees where id = p_employee and status = 'actif';
  if v_emp.id is null then return jsonb_build_object('ok', false, 'error', 'Compte inactif.'); end if;

  -- Wifi du bureau obligatoire (si aucune adresse n'est enregistrée, le téléphone ne peut pas pointer)
  select office_ips into v_ips from public.company_settings limit 1;
  if coalesce(array_length(v_ips, 1), 0) = 0 then
    return jsonb_build_object('ok', false, 'error', 'Le wifi du bureau n''est pas encore enregistré. Pointez sur l''ordinateur du bureau.');
  end if;
  if not (coalesce(p_ip, '') = any (v_ips)) then
    return jsonb_build_object('ok', false, 'error', 'Connectez-vous au wifi du bureau pour pointer.');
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
      -- La pause peut être coupée (ex. 30 min + 30 min) : refusée seulement si tout le temps de pause est déjà pris
      if public.pause_minutes_taken(p_employee, v_today) >= coalesce(v_ws.break_minutes, 60) then
        return jsonb_build_object('ok', false, 'error', format('Pause déjà prise aujourd''hui (%s min au total).', coalesce(v_ws.break_minutes, 60)));
      end if;
    end if;
  end if;

  insert into public.time_punches (employee_id, work_date, kind, punched_at, source, motif)
  values (p_employee, v_today, p_kind, v_now, 'telephone', case when p_kind = 'sortie' then p_motif end);

  perform public.recompute_attendance_day(p_employee, v_today);
  select * into v_day from public.attendance_days where employee_id = p_employee and work_date = v_today;
  return jsonb_build_object('ok', true, 'kind', p_kind, 'at', v_now, 'status', v_day.status, 'late_minutes', v_day.late_minutes,
    'pause_left', greatest(0, coalesce((select break_minutes from public.work_schedules where is_default limit 1), 60) - public.pause_minutes_taken(p_employee, v_today)));
end $$;
-- Appelée uniquement par le serveur (qui lit l'adresse réseau et l'employé connecté)
revoke execute on function public.self_punch(uuid, public.punch_kind, text, text) from public, anon, authenticated;
grant execute on function public.self_punch(uuid, public.punch_kind, text, text) to service_role;

-- Recalcul des journées déjà enregistrées (heures sup. selon la nouvelle règle)
do $$ declare r record; begin
  for r in select employee_id, work_date from public.attendance_days where work_date >= date '2026-11-01' loop
    perform public.recompute_attendance_day(r.employee_id, r.work_date);
  end loop;
end $$;
