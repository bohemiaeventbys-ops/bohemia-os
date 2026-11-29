-- =====================================================================
-- BOHEMIA OS : articles des prestataires et commande par événement
-- - supplier_products : ce que propose chaque prestataire (cake design, pop-cakes…)
-- - supplier_product_prices : prix d'achat et prix de vente (Direction / finance seulement)
-- - event_service_lines : ce qu'on prend chez lui pour un événement (sans prix : visible par l'équipe)
-- - event_service_line_prices : prix figés au moment du choix (finance seulement), remplis automatiquement
-- Rejouable sans risque.
-- =====================================================================

create table if not exists public.supplier_products (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.suppliers (id) on delete cascade,
  category text,                                   -- Cake design, Stand food, Traiteur, Animation, Structure…
  name text not null check (length(trim(name)) > 0),
  unit text not null default 'pièce',              -- pièce, personne, forfait, heure…
  is_active boolean not null default true,
  sort_order int not null default 0,
  created_by uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now()
);
create index if not exists supplier_products_supplier_idx on public.supplier_products (supplier_id, sort_order, name);
alter table public.supplier_products enable row level security;
drop policy if exists sprod_read on public.supplier_products;
create policy sprod_read on public.supplier_products for select to authenticated using (true);
drop policy if exists sprod_write on public.supplier_products;
create policy sprod_write on public.supplier_products for all to authenticated
  using (public.has_perm('suppliers.manage') or public.has_perm('finance.view'))
  with check (public.has_perm('suppliers.manage') or public.has_perm('finance.view'));
drop trigger if exists t_audit on public.supplier_products;
create trigger t_audit after insert or update or delete on public.supplier_products for each row execute function public.audit_trigger();

create table if not exists public.supplier_product_prices (
  product_id uuid primary key references public.supplier_products (id) on delete cascade,
  cost_mad numeric(12, 2) check (cost_mad is null or cost_mad >= 0),    -- ce que le prestataire nous facture
  price_mad numeric(12, 2) check (price_mad is null or price_mad >= 0), -- ce qu'on revend au client
  updated_at timestamptz not null default now()
);
alter table public.supplier_product_prices enable row level security;
drop policy if exists sprice_all on public.supplier_product_prices;
create policy sprice_all on public.supplier_product_prices for all to authenticated
  using (public.has_perm('finance.view')) with check (public.has_perm('finance.view'));
drop trigger if exists t_audit on public.supplier_product_prices;
create trigger t_audit after insert or update or delete on public.supplier_product_prices for each row execute function public.audit_trigger();

create table if not exists public.event_service_lines (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  service_id uuid not null references public.event_services (id) on delete cascade,
  product_id uuid references public.supplier_products (id) on delete set null,
  label text not null check (length(trim(label)) > 0),
  qty numeric(10, 2) not null check (qty > 0),
  unit text,
  note text,
  created_by uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now()
);
create index if not exists event_service_lines_service_idx on public.event_service_lines (service_id, created_at);
create index if not exists event_service_lines_event_idx on public.event_service_lines (event_id);
alter table public.event_service_lines enable row level security;
drop policy if exists esl_read on public.event_service_lines;
create policy esl_read on public.event_service_lines for select to authenticated using (true);
drop policy if exists esl_write on public.event_service_lines;
create policy esl_write on public.event_service_lines for all to authenticated
  using (public.has_perm('events.manage') or public.has_perm('suppliers.manage'))
  with check (public.has_perm('events.manage') or public.has_perm('suppliers.manage'));
drop trigger if exists t_audit on public.event_service_lines;
create trigger t_audit after insert or update or delete on public.event_service_lines for each row execute function public.audit_trigger();

create table if not exists public.event_service_line_prices (
  line_id uuid primary key references public.event_service_lines (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  unit_cost numeric(12, 2),
  unit_price numeric(12, 2)
);
create index if not exists eslp_event_idx on public.event_service_line_prices (event_id);
alter table public.event_service_line_prices enable row level security;
drop policy if exists eslp_all on public.event_service_line_prices;
create policy eslp_all on public.event_service_line_prices for all to authenticated
  using (public.has_perm('finance.view')) with check (public.has_perm('finance.view'));

-- Prix figés automatiquement quand un article est ajouté (même par quelqu'un qui ne voit pas les prix)
create or replace function public.esl_copy_prices()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.product_id is not null then
    insert into public.event_service_line_prices (line_id, event_id, unit_cost, unit_price)
    select new.id, new.event_id, p.cost_mad, p.price_mad from public.supplier_product_prices p where p.product_id = new.product_id
    on conflict (line_id) do nothing;
  end if;
  return new;
end $$;
revoke execute on function public.esl_copy_prices() from public, anon;
drop trigger if exists t_esl_prices on public.event_service_lines;
create trigger t_esl_prices after insert on public.event_service_lines for each row execute function public.esl_copy_prices();
