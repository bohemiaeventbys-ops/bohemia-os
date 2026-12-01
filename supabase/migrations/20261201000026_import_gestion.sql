-- =====================================================================
-- BOHEMIA OS : reprise de l'outil « Gestion & facturation »
-- - legacy_id : l'identifiant d'origine, pour pouvoir relancer l'import sans doublon
-- - expenses.notes : la remarque d'origine de chaque facture d'achat
-- - bank_lines : le relevé bancaire et la caisse (espèces), propriétaire seule
-- Les données elles-mêmes sont dans un fichier à part (jamais dans le code).
-- =====================================================================

alter table public.suppliers add column if not exists legacy_id text;
alter table public.clients add column if not exists legacy_id text;
alter table public.expenses add column if not exists legacy_id text;
alter table public.expenses add column if not exists notes text;
alter table public.invoices add column if not exists legacy_id text;
create unique index if not exists suppliers_legacy_uq on public.suppliers (legacy_id) where legacy_id is not null;
create unique index if not exists clients_legacy_uq on public.clients (legacy_id) where legacy_id is not null;
create unique index if not exists expenses_legacy_uq on public.expenses (legacy_id) where legacy_id is not null;
create unique index if not exists invoices_legacy_uq on public.invoices (legacy_id) where legacy_id is not null;

create table if not exists public.bank_lines (
  id uuid primary key default gen_random_uuid(),
  legacy_id text unique,
  account text not null default 'banque' check (account in ('banque', 'especes')),
  op_date date not null,
  label text not null default '',
  debit numeric(12, 2) not null default 0,
  credit numeric(12, 2) not null default 0,
  category text,
  note text,
  no_invoice boolean not null default false,
  supplier_id uuid references public.suppliers (id) on delete set null,
  client_id uuid references public.clients (id) on delete set null,
  expense_id uuid references public.expenses (id) on delete set null,
  invoice_id uuid references public.invoices (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists bank_lines_date_idx on public.bank_lines (account, op_date);
alter table public.bank_lines enable row level security;
drop policy if exists bank_lines_owner on public.bank_lines;
create policy bank_lines_owner on public.bank_lines for all to authenticated
  using (public.has_perm('finance.view')) with check (public.has_perm('finance.view'));
