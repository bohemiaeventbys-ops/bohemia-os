-- Deadline « créa » pour l'infographiste responsable d'un événement (4 déc, demandé par la propriétaire).
-- Dès qu'un infographiste est mis sur un événement : une tâche « Créa » avec échéance :
--   événement à plus d'une semaine → 24 h ; à une semaine ou moins → le jour même (23 h 59).
-- À faire : maquette, validation avec la direction, envoi dans l'appli, sélection du matériel.
-- La tâche se termine toute seule quand : un design est envoyé ET validé, ET du matériel est sélectionné.
-- Alertes : 2 h avant l'échéance (infographiste), en retard (infographiste + propriétaire + direction).

alter table public.tasks add column if not exists kind text;
create index if not exists tasks_kind_idx on public.tasks (kind) where kind is not null;

create or replace function public.crea_due_local(p_event_date date, p_from timestamptz default now())
returns timestamp language sql stable as $$
  select case
    when p_event_date - (p_from at time zone 'Africa/Casablanca')::date > 7 then (p_from at time zone 'Africa/Casablanca') + interval '24 hours'
    else (p_from at time zone 'Africa/Casablanca')::date + time '23:59'
  end
$$;

create or replace function public.crea_task_on_assign()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_ev public.events; v_due timestamp;
begin
  if new.role <> 'infographiste' or new.employee_id is null then return new; end if;
  select * into v_ev from public.events where id = new.event_id;
  if v_ev.id is null or v_ev.event_date < (now() at time zone 'Africa/Casablanca')::date then return new; end if;
  if exists (select 1 from public.tasks where kind = 'crea' and event_id = new.event_id and assignee_id = new.employee_id) then return new; end if;
  v_due := public.crea_due_local(v_ev.event_date);
  insert into public.tasks (title, description, assignee_id, event_id, priority, due_date, due_time, requires_validation, auto_generated, kind, created_by)
  values ('Créa : ' || v_ev.name || ' (tu es responsable)',
    'Avant le ' || to_char(v_due, 'DD/MM à HH24:MI') || E' :\n1. Créer la maquette\n2. La valider avec la direction\n3. L''envoyer dans l''appli (Design de l''événement)\n4. Sélectionner le matériel\n\nLa tâche se termine toute seule quand le design est validé et le matériel choisi.',
    new.employee_id, new.event_id, case when v_ev.event_date - (now() at time zone 'Africa/Casablanca')::date <= 7 then 'urgente' else 'haute' end::public.task_priority,
    v_due::date, v_due::time, false, true, 'crea', coalesce(new.created_by, public.current_employee_id()));
  return new;
end $$;
drop trigger if exists t_crea_task on public.event_assignments;
create trigger t_crea_task after insert or update of role, employee_id on public.event_assignments for each row execute function public.crea_task_on_assign();

-- Terminée toute seule : design envoyé + validé (infographiste/direction ou cliente) + matériel sélectionné
create or replace function public.crea_check(p_event uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.design_proofs where event_id = p_event and status <> 'annule' and (graphic_ok_at is not null or status = 'valide'))
     and exists (select 1 from public.event_items where event_id = p_event) then
    update public.tasks set status = 'termine', completed_at = now()
     where kind = 'crea' and event_id = p_event and status not in ('termine', 'valide');
  end if;
end $$;

create or replace function public.crea_check_trg()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.crea_check(new.event_id);
  return new;
end $$;
drop trigger if exists t_crea_check on public.design_proofs;
create trigger t_crea_check after insert or update on public.design_proofs for each row execute function public.crea_check_trg();
drop trigger if exists t_crea_check on public.event_items;
create trigger t_crea_check after insert on public.event_items for each row execute function public.crea_check_trg();

-- Alertes (toutes les 15 minutes)
create or replace function public.crea_alerts()
returns int language plpgsql security definer set search_path = public as $$
declare r record; v_to uuid; v_now timestamp := now() at time zone 'Africa/Casablanca'; n int := 0; v_due timestamp;
begin
  for r in select t.*, e.name as ev_name, coalesce(em.first_name, '—') as who
           from public.tasks t join public.events e on e.id = t.event_id left join public.employees em on em.id = t.assignee_id
           where t.kind = 'crea' and t.status not in ('termine', 'valide') and t.due_date is not null loop
    v_due := r.due_date + coalesce(r.due_time, time '23:59');
    if v_due > v_now and v_due - v_now <= interval '2 hours' then
      perform public.notify(r.assignee_id, 'crea_rappel', 'Plus que 2 h pour la créa : ' || r.ev_name,
        'Maquette validée + matériel choisi avant ' || to_char(v_due, 'HH24:MI') || '.', '/evenements/' || r.event_id, 'crea-rappel:' || r.id);
    elsif v_due <= v_now then
      perform public.notify(r.assignee_id, 'crea_retard', 'Créa en retard : ' || r.ev_name,
        'L''échéance était le ' || to_char(v_due, 'DD/MM à HH24:MI') || '.', '/evenements/' || r.event_id, 'crea-retard:' || r.id);
      for v_to in select employee_id from public.finance_owner
                  union select id from public.employees where role = 'admin' and status = 'actif' loop
        if v_to is distinct from r.assignee_id then
          perform public.notify(v_to, 'crea_retard', 'Créa en retard : ' || r.ev_name,
            'Responsable : ' || r.who || ' · échéance ' || to_char(v_due, 'DD/MM à HH24:MI') || '.', '/evenements/' || r.event_id, 'crea-retard:' || r.id);
        end if;
      end loop;
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke execute on function public.crea_alerts() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('bohemia-crea') where exists (select 1 from cron.job where jobname = 'bohemia-crea');
    perform cron.schedule('bohemia-crea', '*/15 * * * *', 'select public.crea_alerts()');
  end if;
end $$;
