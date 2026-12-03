-- =====================================================================
-- BOHEMIA OS : Activités & stands par événement (animations, gonflables,
-- stands, ateliers créatifs) aux prix de la brochure Bohemia Birthdays.
-- - activity_catalog : la liste et les prix (modifiables par la propriétaire)
-- - event_activities : ce qui est choisi pour chaque événement (sans prix :
--   le montant est calculé depuis la liste, visible propriétaire + devis seulement)
-- Rejouable sans risque.
-- =====================================================================

create table if not exists public.activity_catalog (
  code text primary key,
  category text not null check (category in ('animation', 'gonflable', 'stand', 'atelier')),
  name text not null,
  emoji text,
  price numeric(12, 2),          -- stand : prix jusqu'à 20 pers. ; atelier : prix par enfant
  per_person numeric(12, 2) not null default 0,  -- stand : par personne au-delà de 20
  flat boolean not null default false,           -- atelier au forfait (painting board)
  from_price boolean not null default false,     -- « à partir de »
  sort_order int not null default 0,
  is_active boolean not null default true
);
alter table public.activity_catalog enable row level security;
drop policy if exists activity_catalog_read on public.activity_catalog;
create policy activity_catalog_read on public.activity_catalog for select to authenticated using (true);
drop policy if exists activity_catalog_write on public.activity_catalog;
create policy activity_catalog_write on public.activity_catalog for all to authenticated
  using (public.has_perm('finance.view')) with check (public.has_perm('finance.view'));

insert into public.activity_catalog (code, category, name, emoji, price, per_person, flat, from_price, sort_order) values
  ('dj', 'animation', 'Dj sonorisation + animateur (FR/EN)', '🎧', 3000, 0, false, false, 0),
  ('magic', 'animation', 'Magicien', '🎩', 1100, 0, false, false, 10),
  ('makeup', 'animation', 'Maquilleuse pro', '🎨', 850, 0, false, false, 20),
  ('jdance', 'animation', 'Just Dance', '🎵', 800, 0, false, false, 30),
  ('karaoke', 'animation', 'Karaoké', '🎤', 800, 0, false, false, 40),
  ('mascot', 'animation', 'Mascottes', '🧸', 900, 0, false, true, 50),
  ('giant', 'animation', 'Homme géant', '🎪', 1500, 0, false, false, 60),
  ('jongl', 'animation', 'Jongleurs (3 personnes)', '🤹', 3500, 0, false, false, 70),
  ('noel', 'animation', 'Père Noël', '🎅', 1200, 0, false, false, 80),
  ('noelch', 'animation', 'Père Noël avec sa chaise', '🎅', 1600, 0, false, false, 90),
  ('clown', 'animation', 'Clown', '🤡', 850, 0, false, false, 100),
  ('percu', 'animation', 'Groupe percussion', '🥁', 3000, 0, false, false, 110),
  ('spider', 'animation', 'Spider-Man show', '🕷️', 1000, 0, false, false, 120),
  ('batman', 'animation', 'Batman', '🦇', 900, 0, false, false, 130),
  ('bubble', 'animation', 'Spectacle bulles', '🫧', 2300, 0, false, false, 140),
  ('pinv', 'animation', 'Piñata 50 cm avec bâtonnet', '🪅', 400, 0, false, false, 150),
  ('chateau', 'gonflable', 'Château gonflable blanc ou rose', '🏰', 2000, 0, false, false, 160),
  ('toboggan', 'gonflable', 'Château gonflable blanc avec toboggan', '🏰', 2500, 0, false, false, 170),
  ('parcours', 'gonflable', 'Gonflable parcours 5 m × 3 m', '🧗', 1500, 0, false, false, 180),
  ('tobcoul', 'gonflable', 'Gonflable toboggan couleur', '🛝', 1500, 0, false, false, 190),
  ('bhouse', 'gonflable', 'Bubble House', '🫧', 2000, 0, false, false, 200),
  ('gballon', 'gonflable', 'Déco ballons sur le gonflable', '🎈', 500, 0, false, false, 210),
  ('tir', 'gonflable', 'Tir au but', '⚽', 1000, 0, false, false, 220),
  ('basket', 'gonflable', 'Basket-ball', '🏀', 950, 0, false, false, 230),
  ('tramp', 'gonflable', 'Trampoline 1,80 m de diamètre', '🤸', 1200, 0, false, false, 240),
  ('popcorn', 'stand', 'Stand pop-corn', '🍿', 1100, 50, false, false, 250),
  ('barbe', 'stand', 'Stand barbe à papa', '🍭', 1100, 50, false, false, 260),
  ('crepe', 'stand', 'Stand crêpe Nutella', '🥞', 2000, 80, false, false, 270),
  ('gaufre', 'stand', 'Stand gaufres', '🧇', 2000, 80, false, false, 280),
  ('wok', 'stand', 'Stand wok', '🥡', 2000, 100, false, false, 290),
  ('burger', 'stand', 'Stand burger', '🍔', 2700, 135, false, false, 300),
  ('chawarma', 'stand', 'Stand chawarma', '🌯', 2400, 120, false, false, 310),
  ('grill', 'stand', 'Stand grillade', '🍢', 3400, 170, false, false, 320),
  ('sushi', 'stand', 'Stand sushi', '🍣', 3200, 160, false, false, 330),
  ('poke', 'stand', 'Stand poké', '🥗', 3400, 170, false, false, 340),
  ('fromage', 'stand', 'Stand fromagerie', '🧀', 3500, 170, false, false, 350),
  ('tiramisu', 'stand', 'Stand tiramisu', '🍰', 3400, 170, false, false, 360),
  ('glace', 'stand', 'Stand glace', '🍦', 3500, 175, false, false, 370),
  ('peau', 'atelier', 'Peinture à l''eau sur papier', '🖌️', 150, 0, false, false, 380),
  ('pacry', 'atelier', 'Peinture acrylique sur toile', '🎨', 250, 0, false, false, 390),
  ('perlage', 'atelier', 'Perlage', '📿', 200, 0, false, false, 400),
  ('recyc', 'atelier', 'Recyclage', '♻️', 180, 0, false, false, 410),
  ('diy', 'atelier', 'Atelier DIY : casquette ou tote bag (au choix)', '🧢', 300, 0, false, false, 420),
  ('pbtable', 'atelier', 'Painting board sur table', '🖍️', 1500, 0, true, false, 430),
  ('pbmur', 'atelier', 'Painting board sur tableau 1,20 m × 1,60 m', '🖼️', 1500, 0, true, false, 440)
on conflict (code) do nothing;

create table if not exists public.event_activities (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  code text not null references public.activity_catalog (code) on delete cascade,
  qty int not null default 20 check (qty > 0),   -- personnes (stand) ou enfants (atelier) ; sinon 1
  note text,
  created_at timestamptz not null default now(),
  unique (event_id, code)
);
create index if not exists event_activities_event_idx on public.event_activities (event_id);
alter table public.event_activities enable row level security;
drop policy if exists event_activities_read on public.event_activities;
create policy event_activities_read on public.event_activities for select to authenticated using (true);
drop policy if exists event_activities_write on public.event_activities;
create policy event_activities_write on public.event_activities for all to authenticated
  using (public.has_perm('events.manage') or public.has_perm('quotes.make') or public.has_perm('finance.view'))
  with check (public.has_perm('events.manage') or public.has_perm('quotes.make') or public.has_perm('finance.view'));
