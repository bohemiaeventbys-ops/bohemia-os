-- =====================================================================
-- BOHEMIA OS : « Extras » d'un événement : des lignes libres (ce qu'on
-- ajoute en plus, avec quantité) et une zone de notes.
-- Les prix des extras sont à part : propriétaire + « Faire les devis ».
-- Rejouable sans risque.
-- =====================================================================
alter table public.events add column if not exists extras_notes text;

create table if not exists public.event_extras (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  label text not null check (length(trim(label)) between 1 and 200),
  qty numeric(10, 2) not null default 1 check (qty > 0),
  note text check (note is null or length(note) <= 1000),
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists event_extras_event_idx on public.event_extras (event_id, sort_order);
alter table public.event_extras enable row level security;
drop policy if exists event_extras_read on public.event_extras;
create policy event_extras_read on public.event_extras for select to authenticated using (public.current_employee_id() is not null);
drop policy if exists event_extras_write on public.event_extras;
create policy event_extras_write on public.event_extras for all to authenticated
  using (public.has_perm('events.manage') or public.has_perm('quotes.make') or public.has_perm('finance.view'))
  with check (public.has_perm('events.manage') or public.has_perm('quotes.make') or public.has_perm('finance.view'));

create table if not exists public.event_extra_prices (
  extra_id uuid primary key references public.event_extras (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  unit_price numeric(12, 2) check (unit_price is null or unit_price >= 0)
);
alter table public.event_extra_prices enable row level security;
drop policy if exists event_extra_prices_all on public.event_extra_prices;
create policy event_extra_prices_all on public.event_extra_prices for all to authenticated
  using (public.has_perm('finance.view') or public.has_perm('quotes.make'))
  with check (public.has_perm('finance.view') or public.has_perm('quotes.make'));
