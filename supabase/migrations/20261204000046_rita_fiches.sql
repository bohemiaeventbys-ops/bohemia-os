-- Rita peut voir et remplir les fiches employés complètes (adresses, CIN, urgence, documents, actif/inactif).
-- La paie et les chiffres restent réservés à la propriétaire.

insert into public.permissions (key, label, module, sort_order)
values ('employees.private', 'Voir et remplir les fiches complètes (CIN, adresses, documents)', 'Équipe', 15)
on conflict (key) do nothing;

insert into public.employee_permissions (employee_id, permission, granted)
select e.id, p.k, true from public.employees e
cross join (values ('employees.private'), ('employees.manage')) p(k)
where e.status = 'actif' and e.first_name ilike 'rita%'
on conflict (employee_id, permission) do update set granted = true;

drop policy if exists emp_private_admin on public.employee_private;
create policy emp_private_admin on public.employee_private for all to authenticated
  using (public.is_admin() or public.has_perm('employees.private'))
  with check (public.is_admin() or public.has_perm('employees.private'));

do $$
declare n int; o uuid;
begin
  select count(*) into n from public.employee_permissions where permission = 'employees.private' and granted;
  for o in select employee_id from public.finance_owner loop
    perform public.notify(o, 'acces', 'Accès fiches employés',
      case when n > 0 then 'Rita peut maintenant voir et remplir les fiches complètes.'
           else 'Rita introuvable : ouvrez sa fiche dans Équipe, cochez « Voir et remplir les fiches complètes ».' end,
      '/equipe', 'acces-rita-4dec');
  end loop;
end $$;
