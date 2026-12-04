-- Bulletins visibles par l'employé : réglage par employé (4 déc).
-- Pour l'instant : seulement Siham, Douae et Khaoula. La propriétaire change ça dans Paie > Salaires.
alter table public.employee_payroll add column if not exists show_slips boolean not null default false;

update public.employee_payroll ep set show_slips = true
from public.employees e
where e.id = ep.employee_id and e.first_name ~* '^(siham|douae?|doua|khaoula|khawla)';

drop policy if exists payslips_self on public.payslips;
create policy payslips_self on public.payslips for select to authenticated
  using (status = 'publie' and employee_id = public.current_employee_id()
         and exists (select 1 from public.employee_payroll ep where ep.employee_id = payslips.employee_id and ep.show_slips));

-- Publier ne prévient que ceux qui peuvent voir leur bulletin
create or replace function public.payslips_publish(p_ids uuid[])
returns int language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  if not public.has_perm('finance.view') then raise exception 'Réservé à la propriétaire'; end if;
  for r in update public.payslips set status = 'publie', published_at = now()
           where id = any(p_ids) and status = 'brouillon' returning id, employee_id, period loop
    if exists (select 1 from public.employee_payroll ep where ep.employee_id = r.employee_id and ep.show_slips) then
      perform public.notify(r.employee_id, 'bulletin_paie', 'Votre bulletin de paie est prêt',
        to_char(r.period, 'MM/YYYY'), '/paie/' || r.id, 'bulletin:' || r.id);
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

-- Retirer les notifications déjà envoyées à ceux qui ne doivent pas voir
delete from public.notifications nt
using public.employee_payroll ep
where nt.kind = 'bulletin_paie' and nt.recipient_id = ep.employee_id and not ep.show_slips;
