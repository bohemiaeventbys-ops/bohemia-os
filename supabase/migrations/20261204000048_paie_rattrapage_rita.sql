-- 1) Paie : un bulletin tient compte de la date d'entrée (pas de bulletin avant, mois d'entrée au prorata),
--    et on peut préparer les mois passés pour un employé (de … à …).
-- 2) Rita : accès aux fiches complètes, recherche plus large de son compte.

create or replace function public.payroll_days_in_month(p_hire date, p_period date)
returns int language sql immutable as $$
  -- jours ouvrables (lundi à samedi) de la date d'entrée à la fin du mois, 26 au plus
  select case
    when p_hire is null or p_hire <= p_period then 26
    else least(26, (select count(*)::int from generate_series(p_hire, (p_period + interval '1 month - 1 day')::date, interval '1 day') d
                    where extract(isodow from d) < 7))
  end
$$;

create or replace function public.payslips_prepare_for(p_period date, p_employee uuid)
returns int language plpgsql security definer set search_path = public as $$
declare v_period date := date_trunc('month', p_period)::date; n int;
begin
  if public.current_employee_id() is not null and not public.has_perm('finance.view') then raise exception 'Réservé à la propriétaire'; end if;
  insert into public.payslips (employee_id, period, base_gross, transport, panier, dependents, cnss_on, days_worked)
  select ep.employee_id, v_period, ep.base_gross, ep.transport, ep.panier, ep.dependents, ep.cnss,
         public.payroll_days_in_month(e.hire_date, v_period)
  from public.employee_payroll ep join public.employees e on e.id = ep.employee_id
  where e.status = 'actif' and ep.base_gross > 0
    and (p_employee is null or e.id = p_employee)
    and (e.hire_date is null or e.hire_date <= (v_period + interval '1 month - 1 day')::date)
  on conflict (employee_id, period) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.payslips_prepare(p_period date)
returns int language sql security definer set search_path = public as $$
  select public.payslips_prepare_for(p_period, null)
$$;

create or replace function public.payslips_prepare_range(p_employee uuid, p_from date, p_to date)
returns int language plpgsql security definer set search_path = public as $$
declare m date; n int := 0;
begin
  if public.current_employee_id() is not null and not public.has_perm('finance.view') then raise exception 'Réservé à la propriétaire'; end if;
  for m in select generate_series(date_trunc('month', p_from), date_trunc('month', p_to), interval '1 month')::date loop
    n := n + public.payslips_prepare_for(m, p_employee);
  end loop;
  return n;
end $$;
grant execute on function public.payslips_prepare_range(uuid, date, date) to authenticated;
grant execute on function public.payslips_prepare_for(date, uuid) to authenticated;

-- Rita (prénom, nom ou e-mail)
insert into public.employee_permissions (employee_id, permission, granted)
select e.id, p.k, true from public.employees e
cross join (values ('employees.private'), ('employees.manage'), ('employees.view')) p(k)
where (e.first_name || ' ' || coalesce(e.last_name, '') || ' ' || coalesce(e.email, '')) ilike '%rita%'
  and exists (select 1 from public.permissions where key = p.k)
on conflict (employee_id, permission) do update set granted = true;

do $$
declare n int; who text; o uuid;
begin
  select count(*), string_agg(distinct e.first_name || ' ' || coalesce(e.last_name, '') || ' (' || e.status || case when e.user_id is null then ', sans compte' else '' end || ')', ', ')
    into n, who
  from public.employee_permissions ep join public.employees e on e.id = ep.employee_id
  where ep.permission = 'employees.private' and ep.granted;
  for o in select employee_id from public.finance_owner loop
    perform public.notify(o, 'acces', 'Accès fiches complètes',
      case when n > 0 then 'Accès donné à : ' || who || '. Elle doit se déconnecter puis se reconnecter.'
           else 'Rita introuvable dans Équipe : ouvrez sa fiche, carte « Rôle et permissions », cochez « Voir et remplir les fiches complètes ».' end,
      '/equipe', 'acces-rita-4dec-2');
  end loop;
end $$;
