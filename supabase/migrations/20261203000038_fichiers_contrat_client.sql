-- BOHEMIA OS : espace « Fichiers » (Oh My Box / Bohemia) et contrat client depuis l'événement (3 déc)
-- 1) shared_files : catalogues, fiches de prix, gabarits Oh My Box… partagés avec l'équipe.
--    « restricted » = fiche avec des prix : visible seulement par la propriétaire et les personnes qui font les devis.
-- 2) contracts : montant total et acompte saisis à la main (le contrat liste les prestations SANS prix).
--    Les personnes qui font les devis (Douae) peuvent aussi préparer les contrats.

create table if not exists public.shared_files (
  id uuid primary key default gen_random_uuid(),
  section text not null check (section in ('ohmybox', 'bohemia')),
  category text not null default 'autre' check (category in ('catalogue', 'prix', 'gabarit', 'contrat', 'autre')),
  title text not null check (length(trim(title)) between 1 and 160),
  path text not null unique,
  mime text,
  size_bytes bigint,
  restricted boolean not null default false,
  created_by uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now()
);
create index if not exists shared_files_section_idx on public.shared_files (section, category, created_at desc);
alter table public.shared_files enable row level security;

drop policy if exists shared_files_read on public.shared_files;
create policy shared_files_read on public.shared_files for select to authenticated
  using (public.current_employee_id() is not null and (not restricted or public.has_perm('finance.view') or public.has_perm('quotes.make')));
drop policy if exists shared_files_insert on public.shared_files;
create policy shared_files_insert on public.shared_files for insert to authenticated
  with check (public.current_employee_id() is not null and (not restricted or public.has_perm('finance.view') or public.has_perm('quotes.make')));
drop policy if exists shared_files_update on public.shared_files;
create policy shared_files_update on public.shared_files for update to authenticated
  using (created_by = public.current_employee_id() or public.is_admin())
  with check (not restricted or public.has_perm('finance.view') or public.has_perm('quotes.make'));
drop policy if exists shared_files_delete on public.shared_files;
create policy shared_files_delete on public.shared_files for delete to authenticated
  using (created_by = public.current_employee_id() or public.is_admin());

-- Stockage privé : les fichiers « prix » sont rangés sous prive/…
insert into storage.buckets (id, name, public, file_size_limit) values ('shared-files', 'shared-files', false, 52428800)
on conflict (id) do update set file_size_limit = 52428800;
drop policy if exists "fichiers lecture" on storage.objects;
create policy "fichiers lecture" on storage.objects for select to authenticated
  using (bucket_id = 'shared-files' and (name not like 'prive/%' or public.has_perm('finance.view') or public.has_perm('quotes.make')));
drop policy if exists "fichiers depot" on storage.objects;
create policy "fichiers depot" on storage.objects for insert to authenticated
  with check (bucket_id = 'shared-files' and public.current_employee_id() is not null
    and (name not like 'prive/%' or public.has_perm('finance.view') or public.has_perm('quotes.make')));
drop policy if exists "fichiers retrait" on storage.objects;
create policy "fichiers retrait" on storage.objects for delete to authenticated
  using (bucket_id = 'shared-files' and public.is_admin());

-- Contrat client
alter table public.contracts add column if not exists total_mad numeric(12,2);
alter table public.contracts add column if not exists deposit_mad numeric(12,2);
drop policy if exists contracts_all on public.contracts;
create policy contracts_all on public.contracts for all to authenticated
  using (public.has_perm('finance.view') or public.has_perm('quotes.make'))
  with check (public.has_perm('finance.view') or public.has_perm('quotes.make'));
