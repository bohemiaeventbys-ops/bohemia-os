-- =====================================================================
-- BOHEMIA OS : les chiffres pour la propriétaire seule
-- - « Voir les montants » (finance.view) = la propriétaire SEULE, même pas un autre compte admin.
--   Factures, achats, paiements, prix d'achat, marges, TVA, contrats : elle seule.
-- - Nouvelle permission « Faire les devis » (quotes.make) : Douae (et Ayman s'il existe)
--   font les devis et voient leurs montants, rien d'autre en chiffres.
-- - La propriétaire = le premier compte Direction (admin) créé. Rejouable sans risque.
-- =====================================================================

create table if not exists public.finance_owner (
  employee_id uuid primary key references public.employees (id) on delete cascade
);
alter table public.finance_owner enable row level security;
drop policy if exists finance_owner_read on public.finance_owner;
create policy finance_owner_read on public.finance_owner for select to authenticated using (true);

insert into public.finance_owner (employee_id)
select id from public.employees
where role = 'admin' and status = 'actif' and not exists (select 1 from public.finance_owner)
order by created_at limit 1;

-- finance.view : seulement la propriétaire. Le reste ne change pas.
create or replace function public.has_perm(p text)
returns boolean language sql stable security definer set search_path = public as $$
  with me as (
    select id, role from public.employees where user_id = auth.uid() and status = 'actif'
  )
  select coalesce((
    select case
      when p = 'finance.view' then exists (select 1 from public.finance_owner o where o.employee_id = me.id)
      when me.role = 'admin' then true
      else coalesce(
        (select ep.granted from public.employee_permissions ep where ep.employee_id = me.id and ep.permission = p),
        exists (select 1 from public.role_permissions rp where rp.role = me.role and rp.permission = p)
      )
    end
    from me
  ), false)
$$;

create or replace function public.emp_has_perm(p_emp uuid, p text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select case
      when p = 'finance.view' then exists (select 1 from public.finance_owner o where o.employee_id = e.id)
      when e.role = 'admin' then true
      else coalesce(
        (select ep.granted from public.employee_permissions ep where ep.employee_id = e.id and ep.permission = p),
        exists (select 1 from public.role_permissions rp where rp.role = e.role and rp.permission = p))
    end
    from public.employees e where e.id = p_emp and e.status = 'actif'
  ), false)
$$;
revoke execute on function public.emp_has_perm(uuid, text) from public, anon;

-- Nouvelle permission : faire les devis
insert into public.permissions (key, label, module, sort_order)
values ('quotes.make', 'Faire les devis (voit les montants des devis seulement)', 'Finances', 56)
on conflict (key) do nothing;
update public.permissions set label = 'Tous les chiffres (propriétaire seule)' where key = 'finance.view';

insert into public.employee_permissions (employee_id, permission, granted)
select id, 'quotes.make', true from public.employees
where status = 'actif' and (first_name ilike 'doua%' or first_name ilike 'ayman%')
on conflict (employee_id, permission) do update set granted = true;

-- Devis : propriétaire + « Faire les devis »
drop policy if exists quotes_all on public.quotes;
create policy quotes_all on public.quotes for all to authenticated
  using (public.has_perm('finance.view') or public.has_perm('quotes.make'))
  with check (public.has_perm('finance.view') or public.has_perm('quotes.make'));
drop policy if exists qlines_all on public.quote_lines;
create policy qlines_all on public.quote_lines for all to authenticated
  using (public.has_perm('finance.view') or public.has_perm('quotes.make'))
  with check (public.has_perm('finance.view') or public.has_perm('quotes.make'));

-- Clients : visibles pour faire les devis
drop policy if exists clients_read on public.clients;
create policy clients_read on public.clients for select to authenticated
  using (public.has_perm('clients.manage') or public.has_perm('events.manage') or public.has_perm('finance.view') or public.has_perm('quotes.make'));

-- Formules : lecture pour faire un devis « depuis une formule » ; modification : propriétaire
drop policy if exists formulas_all on public.formulas;
drop policy if exists formulas_read on public.formulas;
drop policy if exists formulas_write on public.formulas;
create policy formulas_read on public.formulas for select to authenticated
  using (public.has_perm('finance.view') or public.has_perm('quotes.make'));
create policy formulas_write on public.formulas for all to authenticated
  using (public.has_perm('finance.view')) with check (public.has_perm('finance.view'));

-- Fichiers de devis signés (documents clients)
drop policy if exists "documents clients lecture" on storage.objects;
create policy "documents clients lecture" on storage.objects for select to authenticated
  using (bucket_id = 'client-docs' and (public.has_perm('finance.view') or public.has_perm('quotes.make')));
drop policy if exists "documents clients depot" on storage.objects;
create policy "documents clients depot" on storage.objects for insert to authenticated
  with check (bucket_id = 'client-docs' and (public.has_perm('finance.view') or public.has_perm('quotes.make')));
