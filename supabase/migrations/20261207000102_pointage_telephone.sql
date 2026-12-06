-- =====================================================================
-- BOHEMIA OS : pointage depuis le téléphone (accueil employé)
-- Décision du 6 déc : autorisé, mais SEULEMENT sur le wifi du bureau
-- (company_settings.office_ips). Mêmes règles que le kiosque : arrivée,
-- sorties avec motif / retour, départ ; une arrivée par jour.
-- Les ordinateurs-kiosques continuent de fonctionner comme avant.
-- =====================================================================

alter table public.time_punches drop constraint if exists time_punches_source_check;
alter table public.time_punches add constraint time_punches_source_check check (source in ('kiosque', 'correction', 'telephone'));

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
      if exists (select 1 from public.time_punches where employee_id = p_employee and work_date = v_today and not voided and kind = 'sortie' and motif = 'pause') then
        return jsonb_build_object('ok', false, 'error', 'Pause déjà prise aujourd''hui.');
      end if;
    end if;
  end if;

  insert into public.time_punches (employee_id, work_date, kind, punched_at, source, motif)
  values (p_employee, v_today, p_kind, v_now, 'telephone', case when p_kind = 'sortie' then p_motif end);

  perform public.recompute_attendance_day(p_employee, v_today);
  select * into v_day from public.attendance_days where employee_id = p_employee and work_date = v_today;
  return jsonb_build_object('ok', true, 'kind', p_kind, 'at', v_now, 'status', v_day.status, 'late_minutes', v_day.late_minutes);
end $$;
-- Appelée uniquement par le serveur (qui lit l'adresse réseau et l'employé connecté)
revoke execute on function public.self_punch(uuid, public.punch_kind, text, text) from public, anon, authenticated;
grant execute on function public.self_punch(uuid, public.punch_kind, text, text) to service_role;

-- ---------------------------------------------------------------------
-- Correction : l'employé autorisé voit bien SON bulletin publié.
-- (La règle lisait employee_payroll, que seule la propriétaire peut lire : le bulletin restait invisible.)
-- Un collègue ne voit toujours rien.
-- ---------------------------------------------------------------------
create or replace function public.my_slips_visible()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select ep.show_slips from public.employee_payroll ep where ep.employee_id = public.current_employee_id()), false)
$$;
revoke execute on function public.my_slips_visible() from public, anon;
grant execute on function public.my_slips_visible() to authenticated;
drop policy if exists payslips_self on public.payslips;
create policy payslips_self on public.payslips for select to authenticated
  using (status = 'publie' and employee_id = public.current_employee_id() and public.my_slips_visible());
