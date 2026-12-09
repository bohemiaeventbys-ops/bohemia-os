-- 9 déc : l'employé qui se trompe de bouton (ex. « Sortie » au lieu de « Pause ») peut annuler
-- son DERNIER pointage du jour, seulement dans les 5 minutes. Après, seule la direction corrige.
-- Le pointage n'est jamais effacé : il est marqué annulé et tracé dans attendance_corrections.

create or replace function public.punch_undo(p_employee uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_p public.time_punches;
begin
  select * into v_p from public.time_punches
  where employee_id = p_employee and work_date = public.local_today() and not voided
  order by punched_at desc limit 1;
  if v_p.id is null then
    return jsonb_build_object('ok', false, 'error', 'Aucun pointage à annuler aujourd''hui.');
  end if;
  if v_p.source = 'correction' then
    return jsonb_build_object('ok', false, 'error', 'Ce pointage a été corrigé par la direction : demandez-lui.');
  end if;
  if v_p.created_at < now() - interval '5 minutes' then
    return jsonb_build_object('ok', false, 'error', 'Plus de 5 minutes : demandez à la direction de corriger.');
  end if;
  update public.time_punches set voided = true where id = v_p.id;
  insert into public.attendance_corrections (employee_id, work_date, punch_id, action, old_value, new_value, reason, corrected_by)
  values (p_employee, v_p.work_date, v_p.id, 'annulation',
    jsonb_build_object('kind', v_p.kind, 'at', v_p.punched_at, 'motif', v_p.motif), null,
    'Annulé par l''employé (erreur de bouton)', p_employee);
  perform public.recompute_attendance_day(p_employee, v_p.work_date);
  return jsonb_build_object('ok', true, 'kind', v_p.kind,
    'last_kind', (select kind from public.time_punches where employee_id = p_employee and work_date = v_p.work_date and not voided order by punched_at desc limit 1));
end $$;
revoke execute on function public.punch_undo(uuid) from public, anon, authenticated;
grant execute on function public.punch_undo(uuid) to service_role;

-- Kiosque : même annulation, avec le code PIN et sur le poste autorisé.
create or replace function public.kiosk_undo(p_token text, p_employee uuid, p_pin text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_kiosk public.kiosk_devices;
  v_pin public.employee_pins;
begin
  select * into v_kiosk from public.kiosk_devices
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and is_active;
  if v_kiosk.id is null then
    return jsonb_build_object('ok', false, 'error', 'Ce poste n''est pas autorisé pour le pointage.');
  end if;
  if v_kiosk.employee_id is not null and v_kiosk.employee_id <> p_employee then
    return jsonb_build_object('ok', false, 'error', 'Cet ordinateur n''est pas le vôtre.');
  end if;
  select * into v_pin from public.employee_pins where employee_id = p_employee for update;
  if v_pin.employee_id is null then
    return jsonb_build_object('ok', false, 'error', 'Aucun code PIN défini.');
  end if;
  if v_pin.locked_until is not null and v_pin.locked_until > now() then
    return jsonb_build_object('ok', false, 'error', 'Trop de tentatives. Réessayez dans quelques minutes.');
  end if;
  if extensions.crypt(p_pin, v_pin.pin_hash) <> v_pin.pin_hash then
    update public.employee_pins set
      failed_attempts = failed_attempts + 1,
      locked_until = case when failed_attempts + 1 >= 5 then now() + interval '5 minutes' else null end
    where employee_id = p_employee;
    return jsonb_build_object('ok', false, 'error', 'Code PIN incorrect.');
  end if;
  update public.employee_pins set failed_attempts = 0, locked_until = null where employee_id = p_employee;
  return public.punch_undo(p_employee);
end $$;
revoke execute on function public.kiosk_undo(text, uuid, text) from public, anon, authenticated;
grant execute on function public.kiosk_undo(text, uuid, text) to service_role;
