-- =====================================================================
-- BOHEMIA OS : commandes d'impression par événement (BLM Print, imprimeries…)
-- - print_orders : une commande (imprimerie, statut, date souhaitée, n° BC-AAAA-0001)
-- - print_order_lines : support (vinyle, bâche, forex…), dimensions, quantité, mètres de vinyle
-- - print_order_files : fichiers à envoyer à l'imprimerie (PDF, images), avec aperçu
-- - print_order_prices : prix convenu HT (Direction / finance seulement)
-- Rejouable sans risque.
-- =====================================================================

create or replace function public.can_order_print()
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_perm('events.manage') or public.has_perm('design.manage') or public.has_perm('purchases.manage')
$$;
revoke execute on function public.can_order_print() from public, anon;
grant execute on function public.can_order_print() to authenticated;

create table if not exists public.print_orders (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  supplier_id uuid references public.suppliers (id) on delete set null,
  number text unique,
  title text,
  status text not null default 'a_preparer' check (status in ('a_preparer', 'envoye', 'pret', 'recupere', 'annule')),
  needed_by date,
  notes text,
  created_by uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists print_orders_event_idx on public.print_orders (event_id, created_at);

create or replace function public.print_order_number()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.number is null then new.number := public.next_doc_number('BC'); end if;
  return new;
end $$;
revoke execute on function public.print_order_number() from public, anon;
drop trigger if exists t_print_number on public.print_orders;
create trigger t_print_number before insert on public.print_orders for each row execute function public.print_order_number();
drop trigger if exists t_touch on public.print_orders;
create trigger t_touch before update on public.print_orders for each row execute function public.touch_updated_at();

create table if not exists public.print_order_lines (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.print_orders (id) on delete cascade,
  support text not null check (length(trim(support)) > 0),   -- Vinyle imprimé, Vinyle découpé, Bâche, Forex…
  finish text,                                                -- laminé mat, contrecollé, découpe à la forme…
  width_cm numeric(8, 1) check (width_cm is null or width_cm > 0),
  height_cm numeric(8, 1) check (height_cm is null or height_cm > 0),
  qty int not null default 1 check (qty > 0),
  meters numeric(8, 2) check (meters is null or meters >= 0), -- mètres de vinyle à imprimer
  note text,
  sort_order int not null default 0
);
create index if not exists print_order_lines_order_idx on public.print_order_lines (order_id, sort_order);

create table if not exists public.print_order_files (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.print_orders (id) on delete cascade,
  path text not null,
  preview_path text,
  name text,
  created_by uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now()
);
create index if not exists print_order_files_order_idx on public.print_order_files (order_id, created_at);

create table if not exists public.print_order_prices (
  order_id uuid primary key references public.print_orders (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  amount_mad numeric(12, 2) check (amount_mad is null or amount_mad >= 0)
);

alter table public.print_orders enable row level security;
alter table public.print_order_lines enable row level security;
alter table public.print_order_files enable row level security;
alter table public.print_order_prices enable row level security;

drop policy if exists po_read on public.print_orders;
create policy po_read on public.print_orders for select to authenticated using (true);
drop policy if exists po_write on public.print_orders;
create policy po_write on public.print_orders for all to authenticated using (public.can_order_print()) with check (public.can_order_print());

drop policy if exists pol_read on public.print_order_lines;
create policy pol_read on public.print_order_lines for select to authenticated using (true);
drop policy if exists pol_write on public.print_order_lines;
create policy pol_write on public.print_order_lines for all to authenticated using (public.can_order_print()) with check (public.can_order_print());

drop policy if exists pof_read on public.print_order_files;
create policy pof_read on public.print_order_files for select to authenticated using (true);
drop policy if exists pof_write on public.print_order_files;
create policy pof_write on public.print_order_files for all to authenticated using (public.can_order_print()) with check (public.can_order_print());

drop policy if exists pop_all on public.print_order_prices;
create policy pop_all on public.print_order_prices for all to authenticated using (public.has_perm('finance.view')) with check (public.has_perm('finance.view'));

do $$ declare t text; begin
  foreach t in array array['print_orders', 'print_order_lines', 'print_order_files', 'print_order_prices'] loop
    execute format('drop trigger if exists t_audit on public.%I', t);
    execute format('create trigger t_audit after insert or update or delete on public.%I for each row execute function public.audit_trigger()', t);
  end loop;
end $$;

-- Fichiers à imprimer : lisibles par l'équipe, envoyés par ceux qui commandent (30 Mo max par fichier)
insert into storage.buckets (id, name, public, file_size_limit) values ('print-files', 'print-files', false, 31457280)
on conflict (id) do update set file_size_limit = excluded.file_size_limit;
drop policy if exists "impression lecture" on storage.objects;
create policy "impression lecture" on storage.objects for select to authenticated using (bucket_id = 'print-files');
drop policy if exists "impression envoi" on storage.objects;
create policy "impression envoi" on storage.objects for insert to authenticated with check (bucket_id = 'print-files' and public.can_order_print());
drop policy if exists "impression suppression" on storage.objects;
create policy "impression suppression" on storage.objects for delete to authenticated using (bucket_id = 'print-files' and public.can_order_print());
