-- =====================================================================
-- BOHEMIA OS : Figurines par thème (Teddy Bear, Cirque, Licorne…)
-- Un dossier par thème, l'équipe y met les photos des figurines qu'on a.
-- Tout le monde voit et ajoute ; chacun retire ce qu'il a mis (Direction : tout).
-- Rejouable sans risque.
-- =====================================================================
create table if not exists public.figurine_themes (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 80),
  created_by uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now()
);
create unique index if not exists figurine_themes_name_uq on public.figurine_themes (lower(trim(name)));

create table if not exists public.figurine_photos (
  id uuid primary key default gen_random_uuid(),
  theme_id uuid not null references public.figurine_themes (id) on delete cascade,
  path text not null,
  caption text check (caption is null or length(caption) <= 200),
  created_by uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now()
);
create index if not exists figurine_photos_theme_idx on public.figurine_photos (theme_id, created_at);

alter table public.figurine_themes enable row level security;
alter table public.figurine_photos enable row level security;
drop policy if exists fig_themes_read on public.figurine_themes;
create policy fig_themes_read on public.figurine_themes for select to authenticated using (public.current_employee_id() is not null);
drop policy if exists fig_themes_insert on public.figurine_themes;
create policy fig_themes_insert on public.figurine_themes for insert to authenticated with check (public.current_employee_id() is not null);
drop policy if exists fig_themes_update on public.figurine_themes;
create policy fig_themes_update on public.figurine_themes for update to authenticated
  using (created_by = public.current_employee_id() or public.is_admin()) with check (true);
drop policy if exists fig_themes_delete on public.figurine_themes;
create policy fig_themes_delete on public.figurine_themes for delete to authenticated using (public.is_admin());

drop policy if exists fig_photos_read on public.figurine_photos;
create policy fig_photos_read on public.figurine_photos for select to authenticated using (public.current_employee_id() is not null);
drop policy if exists fig_photos_insert on public.figurine_photos;
create policy fig_photos_insert on public.figurine_photos for insert to authenticated with check (public.current_employee_id() is not null);
drop policy if exists fig_photos_delete on public.figurine_photos;
create policy fig_photos_delete on public.figurine_photos for delete to authenticated
  using (created_by = public.current_employee_id() or public.is_admin());

insert into storage.buckets (id, name, public, file_size_limit) values ('figurines', 'figurines', false, 15728640)
on conflict (id) do nothing;
drop policy if exists "figurines lecture" on storage.objects;
create policy "figurines lecture" on storage.objects for select to authenticated using (bucket_id = 'figurines');
drop policy if exists "figurines depot" on storage.objects;
create policy "figurines depot" on storage.objects for insert to authenticated with check (bucket_id = 'figurines');
drop policy if exists "figurines retrait" on storage.objects;
create policy "figurines retrait" on storage.objects for delete to authenticated using (bucket_id = 'figurines' and public.is_admin());
