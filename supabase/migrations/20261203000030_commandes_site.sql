-- =====================================================================
-- BOHEMIA OS : les demandes du site Bohemia Birthdays arrivent ici.
-- Le site envoie la demande (en plus du WhatsApp) ; on la valide en un
-- toucher, ce qui crée l'événement avec ses activités et stands.
-- Seul le serveur (clé secrète) écrit les nouvelles demandes. Rejouable.
-- =====================================================================

create table if not exists public.web_orders (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique,
  status text not null default 'nouvelle' check (status in ('nouvelle', 'validee', 'refusee')),
  parent_name text,
  phone text,
  event_date date,
  time_start text,
  time_end text,
  place text,
  outside_casa boolean not null default false,
  pack text,
  kids int,
  child_name text,
  child_age text,
  theme text,
  acts jsonb not null default '[]'::jsonb,   -- [{ "code": "popcorn", "qty": 30 }]
  total_mad numeric(12, 2),
  message text,
  event_id uuid references public.events (id) on delete set null,
  handled_by uuid references public.employees (id) on delete set null,
  handled_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists web_orders_status_idx on public.web_orders (status, created_at desc);
alter table public.web_orders enable row level security;
drop policy if exists web_orders_read on public.web_orders;
create policy web_orders_read on public.web_orders for select to authenticated
  using (public.has_perm('finance.view') or public.has_perm('quotes.make') or public.has_perm('events.manage'));
drop policy if exists web_orders_update on public.web_orders;
create policy web_orders_update on public.web_orders for update to authenticated
  using (public.has_perm('finance.view') or public.has_perm('quotes.make') or public.has_perm('events.manage'))
  with check (public.has_perm('finance.view') or public.has_perm('quotes.make') or public.has_perm('events.manage'));
