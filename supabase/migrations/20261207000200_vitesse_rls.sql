-- Vitesse : les règles d'accès (RLS) appelaient has_perm(), current_employee_id(), is_admin()…
-- pour CHAQUE ligne lue. En les écrivant « (select fonction()) », Postgres ne les calcule
-- qu'une fois par requête (et peut utiliser les index, ex. notifications du destinataire).
-- Même résultat, mêmes droits : seule la façon de calculer change.
do $$
declare
  r record;
  pat constant text := '(?<!SELECT )\m(public\.)?(has_perm\(''[a-z_.]+''::text\)|current_employee_id\(\)|is_admin\(\)|can_order_print\(\)|can_move_stock\(\)|my_slips_visible\(\))';
  q text; c text; sql text;
begin
  perform set_config('search_path', 'public, extensions', true);
  for r in
    select schemaname, tablename, policyname, qual, with_check
    from pg_policies
    where schemaname in ('public', 'storage')
      and (coalesce(qual, '') ~ pat or coalesce(with_check, '') ~ pat)
  loop
    q := regexp_replace(r.qual, pat, '( SELECT \& AS v)', 'g');
    c := regexp_replace(r.with_check, pat, '( SELECT \& AS v)', 'g');
    sql := format('alter policy %I on %I.%I', r.policyname, r.schemaname, r.tablename);
    if q is not null then sql := sql || format(' using (%s)', q); end if;
    if c is not null then sql := sql || format(' with check (%s)', c); end if;
    execute sql;
  end loop;
end $$;

-- Tâches : la règle de lecture passait par can_see_task(id) pour chaque tâche (plusieurs requêtes par ligne).
-- Même règle, écrite directement : voir tout (tasks.view_all), ses tâches, celles qu'on a créées,
-- celles de ses départements, ou celles où l'on est collaborateur.
create or replace function public.my_task_ids_as_collaborator()
returns setof uuid language sql stable security definer set search_path = public as $$
  select c.task_id from public.task_collaborators c where c.employee_id = public.current_employee_id()
$$;

drop policy if exists tasks_read on public.tasks;
create policy tasks_read on public.tasks for select to authenticated using (
  (select public.has_perm('tasks.view_all'))
  or assignee_id = (select public.current_employee_id())
  or created_by = (select public.current_employee_id())
  or department_id in (select public.managed_department_ids())
  or id in (select public.my_task_ids_as_collaborator())
);

create index if not exists task_collaborators_employee_idx on public.task_collaborators (employee_id);
create index if not exists tasks_assignee_idx on public.tasks (assignee_id);
create index if not exists tasks_created_by_idx on public.tasks (created_by);
