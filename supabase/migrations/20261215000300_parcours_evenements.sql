-- 15 déc : parcours Événements (création rapide en brouillon, demande / option / confirmé, activité, fiche en 6 sections).
-- Rien n'est supprimé : les colonnes existantes restent, les nouvelles sont facultatives.

-- 1) Statut « Option » entre la demande (prospect) et l'événement confirmé.
alter type public.event_status add value if not exists 'option' after 'devis_envoye';

-- 2) Brouillon : la date peut être inconnue au premier appel.
alter table public.events alter column event_date drop not null;

-- 3) Activité (Bohemia Events / Bohemia Birthdays), ville, brief, événement d'origine (duplication).
alter table public.events add column if not exists activity text not null default 'events';
alter table public.events drop constraint if exists events_activity_check;
alter table public.events add constraint events_activity_check check (activity in ('events', 'birthdays'));
alter table public.events add column if not exists city text;
alter table public.events add column if not exists brief text;
alter table public.events add column if not exists duplicated_from uuid references public.events (id) on delete set null;
-- Les anniversaires existants passent dans l'activité Bohemia Birthdays.
update public.events set activity = 'birthdays' where event_type = 'anniversaire' and activity = 'events';
create index if not exists events_status_idx on public.events (status);

-- 4) Tâches automatiques : rien tant que c'est une demande ou une option, ou que la date manque.
create or replace function public.generate_event_tasks(p_event uuid)
returns int language plpgsql security definer set search_path = public as $$
declare
  e public.events;
  t public.task_templates;
  v_due date;
  v_n int := 0;
  v_today date := public.local_today();
begin
  if auth.uid() is not null and not (public.has_perm('events.manage') or public.has_perm('tasks.create')) then raise exception 'Permission refusée'; end if;
  select * into e from public.events where id = p_event;
  if e.id is null or e.event_date is null or e.status::text in ('prospect', 'option', 'annule', 'realise', 'cloture') then return 0; end if;
  for t in
    select * from public.task_templates
    where is_active and (cardinality(event_types) = 0 or e.event_type = any (event_types))
    order by sort_order
  loop
    v_due := e.event_date + t.offset_days;
    insert into public.tasks (title, description, expected_result, assignee_id, department_id, event_id, priority,
      planned_date, due_date, due_time, requires_validation, created_by, template_id, auto_generated)
    values (t.title, t.description, t.expected_result,
      coalesce(t.assignee_id, public.department_lead(t.department_id)), t.department_id, e.id,
      case when v_due < v_today and t.priority in ('normale', 'basse') then 'haute' else t.priority end,
      greatest(v_due, v_today), greatest(v_due, v_today), t.due_time, t.requires_validation,
      coalesce(public.current_employee_id(), e.created_by), t.id, true)
    on conflict (event_id, template_id) where template_id is not null and event_id is not null do nothing;
    if found then v_n := v_n + 1; end if;
  end loop;
  return v_n;
end $$;

create or replace function public.events_auto_tasks()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_shift int;
begin
  if tg_op = 'INSERT' then
    perform public.generate_event_tasks(new.id);
  elsif (new.status is distinct from old.status and old.status::text in ('prospect', 'option'))
     or (old.event_date is null and new.event_date is not null) then
    perform public.generate_event_tasks(new.id);
  end if;
  if tg_op = 'UPDATE' and old.event_date is not null and new.event_date is not null and new.event_date is distinct from old.event_date then
    v_shift := new.event_date - old.event_date;
    update public.tasks set
      due_date = greatest(due_date + v_shift, public.local_today()),
      planned_date = greatest(coalesce(planned_date, due_date) + v_shift, public.local_today())
    where event_id = new.id and auto_generated and status in ('a_faire', 'en_attente');
  end if;
  if tg_op = 'UPDATE' and new.status = 'annule' and old.status <> 'annule' then
    update public.tasks set status = 'termine', completed_at = now(), blocked_reason = 'Événement annulé'
    where event_id = new.id and auto_generated and status in ('a_faire', 'en_attente');
  end if;
  return new;
end $$;

-- 5) Conflits de matériel sur une période : pour chaque article réservé, la quantité qui manque et les autres dossiers concernés.
create or replace function public.stock_conflicts(p_from date, p_to date)
returns table (event_id uuid, item_id uuid, item_name text, wanted int, available int, missing int, others uuid[])
language sql stable security definer set search_path = public as $$
  select ei.event_id, ei.item_id, i.name, ei.qty, public.stock_available(ei.item_id, ei.event_id),
         ei.qty - public.stock_available(ei.item_id, ei.event_id),
         array(select o.event_id from public.event_items o join public.events eo on eo.id = o.event_id
               where o.item_id = ei.item_id and o.event_id <> ei.event_id and o.status <> 'retourne' and eo.status <> 'annule'
                 and public.events_overlap(eo.id, ei.event_id))
  from public.event_items ei
  join public.events e on e.id = ei.event_id
  join public.stock_items i on i.id = ei.item_id
  where e.status <> 'annule' and ei.status <> 'retourne' and e.event_date between p_from and p_to
    and ei.qty > public.stock_available(ei.item_id, ei.event_id)
$$;
revoke execute on function public.stock_conflicts(date, date) from public, anon;
grant execute on function public.stock_conflicts(date, date) to authenticated;
