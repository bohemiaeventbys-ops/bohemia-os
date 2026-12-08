-- BOHEMIA OS : ce qu'on paie au prestataire pour chaque stand / gonflable / animation (8 déc)
-- Prix d'achat (pas le prix client) : stand = prix jusqu'à 20 pers. + par personne en plus ; sinon prix fixe.
-- Visible et modifiable par la propriétaire seulement (finance.view).
create table if not exists public.activity_costs (
  code text primary key references public.activity_catalog (code) on delete cascade,
  cost numeric(12, 2),
  cost_per_person numeric(12, 2) not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.activity_costs enable row level security;
drop policy if exists activity_costs_all on public.activity_costs;
create policy activity_costs_all on public.activity_costs for all to authenticated
  using ((select public.has_perm('finance.view'))) with check ((select public.has_perm('finance.view')));
