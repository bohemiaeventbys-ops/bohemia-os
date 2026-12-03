-- =====================================================================
-- BOHEMIA OS : Figurines en 3 rubriques + « À trier »
-- - kind : theme (Lapin, Dior…), prenom (prénoms découpés réutilisables),
--   pancarte (pancartes des stands : pop-corn, barbe à papa…)
-- - une photo sans dossier = « À trier » : on l'envoie en vrac, on la range d'un toucher
-- Rejouable sans risque.
-- =====================================================================
alter table public.figurine_themes add column if not exists kind text not null default 'theme';
alter table public.figurine_themes drop constraint if exists figurine_themes_kind_check;
alter table public.figurine_themes add constraint figurine_themes_kind_check check (kind in ('theme', 'prenom', 'pancarte'));
drop index if exists public.figurine_themes_name_uq;
create unique index if not exists figurine_themes_kind_name_uq on public.figurine_themes (kind, lower(trim(name)));

alter table public.figurine_photos alter column theme_id drop not null;
drop policy if exists fig_photos_update on public.figurine_photos;
create policy fig_photos_update on public.figurine_photos for update to authenticated
  using (public.current_employee_id() is not null) with check (public.current_employee_id() is not null);

insert into public.figurine_themes (kind, name, created_by)
select v.kind, v.name, null from (values
  ('theme', 'Lapin'), ('theme', 'Coachella'), ('theme', 'Groovy'), ('theme', 'Princesse'), ('theme', 'Reine des Neiges (Elsa)'),
  ('theme', 'Dior'), ('theme', 'Dior bleu'), ('theme', 'Voiture chic'), ('theme', 'Hot Wheels'), ('theme', 'Stitch'),
  ('theme', 'Soleil'), ('theme', 'Film / Cinéma'), ('theme', 'K-pop'),
  ('pancarte', 'Pop-corn'), ('pancarte', 'Barbe à papa'), ('pancarte', 'Crêpes'), ('pancarte', 'Gaufres'), ('pancarte', 'Glace'),
  ('pancarte', 'Chawarma'), ('pancarte', 'Burger'), ('pancarte', 'Wok'), ('pancarte', 'Sushi'), ('pancarte', 'Grillade'),
  ('pancarte', 'Poké'), ('pancarte', 'Tiramisu'), ('pancarte', 'Fromagerie'), ('pancarte', 'Candy bar'), ('pancarte', 'Boissons')
) as v(kind, name)
where not exists (select 1 from public.figurine_themes t where t.kind = v.kind and lower(trim(t.name)) = lower(trim(v.name)));
