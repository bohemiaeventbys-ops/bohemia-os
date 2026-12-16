-- Collaborations (influenceuses) : un dossier interne léger dans Événements.
-- activity = 'collab' ; pas de tâches automatiques ; montants dans event_collabs (propriétaire + commerciale seulement).

alter table public.events drop constraint if exists events_activity_check;
alter table public.events add constraint events_activity_check check (activity in ('events', 'birthdays', 'collab'));

alter table public.event_design_photos drop constraint if exists event_design_photos_section_check;
alter table public.event_design_photos add constraint event_design_photos_section_check check (section in ('setup', 'welcome', 'autres', 'collab'));

create table if not exists public.event_collabs (
  event_id uuid primary key references public.events (id) on delete cascade,
  instagram text,
  total_cost numeric(12, 2) not null default 0 check (total_cost >= 0),       -- coût total de la prestation
  client_amount numeric(12, 2) not null default 0 check (client_amount >= 0), -- ce que la cliente paie (saisi à la main)
  pct1 int not null default 50 check (pct1 between 0 and 100),
  pct2 int not null default 30 check (pct2 between 0 and 100),
  pct3 int not null default 20 check (pct3 between 0 and 100),
  paid1_on date, paid2_on date, paid3_on date,
  our_work text,        -- ce que Bohemia lui fait (décor, stands, prestations…)
  her_part text,        -- ce qu'elle publie en échange (posts, stories, reels, mentions…)
  terms text,           -- conditions particulières du contrat
  signed_on date,
  updated_at timestamptz not null default now()
);
alter table public.event_collabs enable row level security;
drop policy if exists collab_all on public.event_collabs;
create policy collab_all on public.event_collabs for all to authenticated
  using ((select public.has_perm('finance.view')) or (select public.has_perm('quotes.make')))
  with check ((select public.has_perm('finance.view')) or (select public.has_perm('quotes.make')));

-- Pas de tâches automatiques (J-30 → J+1) pour une collaboration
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
  if e.id is null or e.event_date is null or e.status::text in ('prospect', 'option', 'annule', 'realise', 'cloture') or e.activity = 'collab' then return 0; end if;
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
