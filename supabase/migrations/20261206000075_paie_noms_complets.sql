-- Bulletins : nom + prénom repris de la fiche employé actuelle (aussi pour les bulletins publiés)
update public.payslips p
set info = coalesce(p.info, '{}'::jsonb) || jsonb_build_object('first_name', e.first_name, 'last_name', e.last_name)
from public.employees e
where e.id = p.employee_id
  and (p.info ->> 'last_name' is distinct from e.last_name or p.info ->> 'first_name' is distinct from e.first_name);

do $$
declare n int; m int;
begin
  select count(*) into n from public.employees where status = 'actif' and coalesce(trim(last_name), '') = '';
  select count(*) into m from public.payslips where coalesce(trim(info ->> 'last_name'), '') = '';
  raise notice 'Employés actifs sans nom de famille : %, bulletins sans nom : %', n, m;
end $$;
