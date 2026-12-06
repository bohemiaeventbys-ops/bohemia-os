-- Rubriques du design : Set up, Welcome board, Autres (photos sous « Design de l'événement »)
create table if not exists public.event_design_photos (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  section text not null check (section in ('setup', 'welcome', 'autres')),
  file_path text not null,
  created_by uuid references public.employees (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists event_design_photos_event_idx on public.event_design_photos (event_id, section, created_at);
alter table public.event_design_photos enable row level security;
drop policy if exists edp_read on public.event_design_photos;
create policy edp_read on public.event_design_photos for select to authenticated using (true);
drop policy if exists edp_write on public.event_design_photos;
create policy edp_write on public.event_design_photos for all to authenticated
  using (public.has_perm('events.manage') or public.has_perm('design.manage'))
  with check (public.has_perm('events.manage') or public.has_perm('design.manage'));
