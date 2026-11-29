-- =====================================================================
-- BOHEMIA OS : formules toutes prêtes (Bohemia Birthdays) pour faire un devis en 1 clic
-- - formulas : formules anniversaire (prix 10/15/20 enfants + prix par enfant au-delà), animations,
--   gonflables, stands (20 pers. min + supplément), ateliers (par enfant), options.
-- - « Qui s'en occupe » : Bohemia, Romaïsa (cake design), Mouna (gonflables, animation, crêpes)…
-- Prix de vente HT, visibles par la Direction / finance seulement. Rejouable : les prix déjà modifiés ne sont pas écrasés.
-- =====================================================================

create table if not exists public.formulas (
  id uuid primary key default gen_random_uuid(),
  code text unique,
  category text not null,
  name text not null check (length(trim(name)) > 0),
  description text,
  included jsonb not null default '[]'::jsonb,   -- [{section, items[]}]
  pricing jsonb not null default '{}'::jsonb,    -- {mode: paliers|forfait|par_enfant|stand|sur_mesure, …}
  made_by text,                                  -- qui s'en occupe
  supplier_id uuid references public.suppliers (id) on delete set null,
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.formulas enable row level security;
drop policy if exists formulas_all on public.formulas;
create policy formulas_all on public.formulas for all to authenticated
  using (public.has_perm('finance.view')) with check (public.has_perm('finance.view'));
drop trigger if exists t_touch on public.formulas;
create trigger t_touch before update on public.formulas for each row execute function public.touch_updated_at();
drop trigger if exists t_audit on public.formulas;
create trigger t_audit after insert or update or delete on public.formulas for each row execute function public.audit_trigger();

insert into public.formulas (code, category, name, description, included, pricing, made_by, sort_order) values
('bb-sparkle', 'Formules anniversaire', 'Simple Sparkle', '10, 15 ou 20 enfants ; au-delà de 20 : 320 DH par enfant en plus. Durée 4 h. Thème au choix.', '[{"section": "Décor (Bohemia)", "items": ["1 backdrop imprimé sur forex + 1 figurine", "Prénom personnalisé", "Arche de ballons sur un côté, aux couleurs du thème", "Welcome board (pancarte + chevalet)"]}, {"section": "Tables (Bohemia)", "items": ["2 tables à gâteau, cylindriques ou cubiques", "1 support à gâteau"]}, {"section": "Gâteau et douceurs (Romaïsa)", "items": ["Cake design à thème, bougie + flamme", "Pop cakes", "Sablés"]}, {"section": "Papeterie personnalisée (Bohemia), 1 par enfant", "items": ["Assiette", "Gobelet", "Set de couverts", "Boîte surprise 3D", "Boîte à pop-corn", "Petite bouteille d''eau personnalisée (ou sticker)", "Mini topper cake"]}]'::jsonb, '{"mode": "paliers", "prices": {"10": 6400, "15": 7200, "20": 7990}, "extra": 320}'::jsonb, 'Bohemia + Romaïsa (cake design)', 1),
('bb-estrade-sparkle', 'Options', 'Estrade 10 cm 2 m × 1 m (Simple Sparkle)', 'Longueur du setup, moquette couleur du thème.', '[]'::jsonb, '{"mode": "forfait", "price": 800}'::jsonb, 'Bohemia', 50),
('bb-midway', 'Formules anniversaire', 'Happy Midway', '10, 15 ou 20 enfants ; au-delà de 20 : 430 DH par enfant en plus. Durée 4 h. Thème au choix.', '[{"section": "Décor (Bohemia)", "items": ["2 backdrops imprimés sur forex + 2 figurines", "Prénom personnalisé", "Arche de ballons sur deux côtés, aux couleurs du thème", "Welcome board (pancarte + chevalet)"]}, {"section": "Tables (Bohemia)", "items": ["2 à 3 tables à gâteau, cylindriques ou cubiques", "2 à 3 supports à gâteau"]}, {"section": "Gâteau et douceurs (Romaïsa)", "items": ["Cake design à thème, bougies + flammes", "Pop cakes", "Sablés", "Cupcakes"]}, {"section": "Papeterie personnalisée (Bohemia), 1 par enfant", "items": ["Assiette", "Gobelet", "Set de couverts", "Boîte surprise 3D", "Boîte à pop-corn", "Petite bouteille d''eau personnalisée (ou sticker)", "Mini topper cake"]}]'::jsonb, '{"mode": "paliers", "prices": {"10": 8750, "15": 9700, "20": 10700}, "extra": 430}'::jsonb, 'Bohemia + Romaïsa (cake design)', 2),
('bb-estrade-midway', 'Options', 'Estrade 10 cm 2 m × 4 m (Happy Midway)', 'Longueur du setup, moquette couleur du thème.', '[]'::jsonb, '{"mode": "forfait", "price": 1300}'::jsonb, 'Bohemia', 51),
('bb-prestige', 'Formules anniversaire', 'Prestige Birthday', '10, 15 ou 20 enfants ; au-delà de 20 : 560 DH par enfant en plus. Durée 4 h. Thème au choix.', '[{"section": "Décor (Bohemia)", "items": ["3 backdrops ou plus + 3 à 4 figurines", "Prénom personnalisé en 3D", "Arche de ballons sur deux côtés, aux couleurs du thème", "Photobox 80 × 60 cm à thème", "Chiffre géant lumineux", "Welcome board (pancarte + chevalet)"]}, {"section": "Tables (Bohemia)", "items": ["3 à 4 tables à gâteau, cylindriques ou cubiques", "3 à 4 supports à gâteau"]}, {"section": "Gâteau et douceurs (Romaïsa)", "items": ["Cake design à thème, bougies + flammes + big topper", "Pop cakes", "Sablés", "Cupcakes", "Magnums"]}, {"section": "Papeterie personnalisée (Bohemia), 1 par enfant", "items": ["Assiette", "Gobelet", "Set de couverts", "Boîte surprise 3D", "Boîte à pop-corn", "Petite bouteille d''eau personnalisée (ou sticker)", "Mini topper cake"]}]'::jsonb, '{"mode": "paliers", "prices": {"10": 11600, "15": 12850, "20": 14050}, "extra": 560}'::jsonb, 'Bohemia + Romaïsa (cake design)', 3),
('bb-estrade-prestige', 'Options', 'Estrade 10 cm 2 m × 6 m (Prestige Birthday)', 'Longueur du setup, moquette couleur du thème.', '[]'::jsonb, '{"mode": "forfait", "price": 2000}'::jsonb, 'Bohemia', 52),
('bb-opt-table', 'Options', 'Table en plus (cylindrique ou cubique)', '', '[]'::jsonb, '{"mode": "forfait", "price": 200}'::jsonb, 'Bohemia', 60),
('bb-opt-chiffre', 'Options', 'Chiffre géant lumineux (par chiffre)', '', '[]'::jsonb, '{"mode": "forfait", "price": 400}'::jsonb, 'Bohemia', 61),
('bb-opt-heure', 'Options', 'Heure en plus (au-delà de 4 h)', '', '[]'::jsonb, '{"mode": "forfait", "price": 350}'::jsonb, 'Bohemia', 62),
('bb-opt-assise', 'Options', 'Assise ateliers : table en S + chaises Napoléon (par 10 enfants)', '', '[]'::jsonb, '{"mode": "forfait", "price": 1200}'::jsonb, 'Bohemia', 63),
('bb-opt-support', 'Options', 'Support à gâteau en plus', '', '[]'::jsonb, '{"mode": "forfait", "price": 50}'::jsonb, 'Bohemia', 64),
('bb-opt-casse', 'Options', 'Caution casse', '', '[]'::jsonb, '{"mode": "forfait", "price": 500}'::jsonb, 'Bohemia', 65),
('bb-surmesure', 'Formules anniversaire', 'Anniversaire sur mesure', 'Sur devis : on ajoute les lignes une par une.', '[]'::jsonb, '{"mode":"sur_mesure"}'::jsonb, 'Bohemia', 9),
('bb-dj', 'Animation', 'Dj sonorisation + animateur (FR/EN)', 'DJ et animateur toute la fête · chorégraphies, danses, tir à la corde, saut en sac, chaises musicales', '[]'::jsonb, '{"mode": "forfait", "price": 3000}'::jsonb, 'Mouna', 101),
('bb-magic', 'Animation', 'Magicien', '1 show de 20 à 30 min', '[]'::jsonb, '{"mode": "forfait", "price": 1100}'::jsonb, 'Mouna', 102),
('bb-makeup', 'Animation', 'Maquilleuse pro', 'Toute la fête · elle apporte sa table et son maquillage', '[]'::jsonb, '{"mode": "forfait", "price": 850}'::jsonb, 'Mouna', 103),
('bb-jdance', 'Animation', 'Just Dance', 'Toute la fête · écran de projection fourni', '[]'::jsonb, '{"mode": "forfait", "price": 800}'::jsonb, 'Mouna', 104),
('bb-karaoke', 'Animation', 'Karaoké', 'Toute la fête · écran de projection et micro fournis', '[]'::jsonb, '{"mode": "forfait", "price": 800}'::jsonb, 'Mouna', 105),
('bb-mascot', 'Animation', 'Mascottes', 'Présente 3 h · vous choisissez la mascotte', '[]'::jsonb, '{"mode": "forfait", "price": 900, "from": true}'::jsonb, 'Mouna', 106),
('bb-giant', 'Animation', 'Homme géant', 'Présent 2 h', '[]'::jsonb, '{"mode": "forfait", "price": 1500}'::jsonb, 'Mouna', 107),
('bb-jongl', 'Animation', 'Jongleurs (3 personnes)', '2 spectacles de 15 min', '[]'::jsonb, '{"mode": "forfait", "price": 3500}'::jsonb, 'Mouna', 108),
('bb-noel', 'Animation', 'Père Noël', 'Présent 3 h', '[]'::jsonb, '{"mode": "forfait", "price": 1200}'::jsonb, 'Mouna', 109),
('bb-noelch', 'Animation', 'Père Noël avec sa chaise', 'Présent 3 h · avec sa chaise pour les photos', '[]'::jsonb, '{"mode": "forfait", "price": 1600}'::jsonb, 'Mouna', 110),
('bb-clown', 'Animation', 'Clown', 'Toute la fête', '[]'::jsonb, '{"mode": "forfait", "price": 850}'::jsonb, 'Mouna', 111),
('bb-percu', 'Animation', 'Groupe percussion', '2 passages de 15 min', '[]'::jsonb, '{"mode": "forfait", "price": 3000}'::jsonb, 'Mouna', 112),
('bb-spider', 'Animation', 'Spider-Man show', 'Show de 20 à 30 min · 2 passages', '[]'::jsonb, '{"mode": "forfait", "price": 1000}'::jsonb, 'Mouna', 113),
('bb-batman', 'Animation', 'Batman', 'Présent 3 h', '[]'::jsonb, '{"mode": "forfait", "price": 900}'::jsonb, 'Mouna', 114),
('bb-bubble', 'Animation', 'Spectacle bulles', '', '[]'::jsonb, '{"mode": "forfait", "price": 2300}'::jsonb, 'Mouna', 115),
('bb-pinv', 'Animation', 'Piñata 50 cm avec bâtonnet', 'Livrée vide, sans remplissage', '[]'::jsonb, '{"mode": "forfait", "price": 400}'::jsonb, 'Mouna', 116),
('bb-chateau', 'Gonflables et jeux', 'Château gonflable blanc ou rose', 'Prix fixe pour la fête. 4 h incluses.', '[]'::jsonb, '{"mode": "forfait", "price": 2000}'::jsonb, 'Mouna', 117),
('bb-toboggan', 'Gonflables et jeux', 'Château gonflable blanc avec toboggan', 'Prix fixe pour la fête. 4 h incluses.', '[]'::jsonb, '{"mode": "forfait", "price": 2500}'::jsonb, 'Mouna', 118),
('bb-parcours', 'Gonflables et jeux', 'Gonflable parcours 5 m × 3 m', 'Prix fixe pour la fête. 4 h incluses.', '[]'::jsonb, '{"mode": "forfait", "price": 1500}'::jsonb, 'Mouna', 119),
('bb-tobcoul', 'Gonflables et jeux', 'Gonflable toboggan couleur', 'Prix fixe pour la fête. 4 h incluses.', '[]'::jsonb, '{"mode": "forfait", "price": 1500}'::jsonb, 'Mouna', 120),
('bb-bhouse', 'Gonflables et jeux', 'Bubble House', 'Prix fixe pour la fête. 4 h incluses.', '[]'::jsonb, '{"mode": "forfait", "price": 2000}'::jsonb, 'Mouna', 121),
('bb-gballon', 'Gonflables et jeux', 'Déco ballons sur le gonflable', 'Prix fixe pour la fête. 4 h incluses.', '[]'::jsonb, '{"mode": "forfait", "price": 500}'::jsonb, 'Mouna', 122),
('bb-tir', 'Gonflables et jeux', 'Tir au but', 'Prix fixe pour la fête. 4 h incluses.', '[]'::jsonb, '{"mode": "forfait", "price": 1000}'::jsonb, 'Mouna', 123),
('bb-basket', 'Gonflables et jeux', 'Basket-ball', 'Prix fixe pour la fête. 4 h incluses.', '[]'::jsonb, '{"mode": "forfait", "price": 950}'::jsonb, 'Mouna', 124),
('bb-tramp', 'Gonflables et jeux', 'Trampoline 1,80 m de diamètre', 'Prix fixe pour la fête. 4 h incluses.', '[]'::jsonb, '{"mode": "forfait", "price": 1200}'::jsonb, 'Mouna', 125),
('bb-popcorn', 'Stands', 'Stand pop-corn', 'Prix pour 20 personnes minimum, puis supplément par personne. 1,5 portion par personne.', '[]'::jsonb, '{"mode": "stand", "base": 1100, "min": 20, "per_pers": 50}'::jsonb, null, 126),
('bb-barbe', 'Stands', 'Stand barbe à papa', 'Prix pour 20 personnes minimum, puis supplément par personne. 1,5 portion par personne.', '[]'::jsonb, '{"mode": "stand", "base": 1100, "min": 20, "per_pers": 50}'::jsonb, null, 127),
('bb-crepe', 'Stands', 'Stand crêpe Nutella', 'Prix pour 20 personnes minimum, puis supplément par personne. 1,5 portion par personne.', '[]'::jsonb, '{"mode": "stand", "base": 2000, "min": 20, "per_pers": 80}'::jsonb, 'Mouna', 128),
('bb-gaufre', 'Stands', 'Stand gaufres', 'Prix pour 20 personnes minimum, puis supplément par personne. 1,5 portion par personne.', '[]'::jsonb, '{"mode": "stand", "base": 2000, "min": 20, "per_pers": 80}'::jsonb, 'Mouna', 129),
('bb-wok', 'Stands', 'Stand wok', 'Prix pour 20 personnes minimum, puis supplément par personne. 1 portion par personne.', '[]'::jsonb, '{"mode": "stand", "base": 2000, "min": 20, "per_pers": 100}'::jsonb, null, 130),
('bb-burger', 'Stands', 'Stand burger', 'Prix pour 20 personnes minimum, puis supplément par personne. 1 portion par personne.', '[]'::jsonb, '{"mode": "stand", "base": 2700, "min": 20, "per_pers": 135}'::jsonb, 'Mehdi', 131),
('bb-chawarma', 'Stands', 'Stand chawarma', 'Prix pour 20 personnes minimum, puis supplément par personne. 1,5 portion par personne.', '[]'::jsonb, '{"mode": "stand", "base": 2400, "min": 20, "per_pers": 120}'::jsonb, 'Mehdi', 132),
('bb-grill', 'Stands', 'Stand grillade', 'Prix pour 20 personnes minimum, puis supplément par personne. 1 portion par personne.', '[]'::jsonb, '{"mode": "stand", "base": 3400, "min": 20, "per_pers": 170}'::jsonb, 'Mehdi', 133),
('bb-sushi', 'Stands', 'Stand sushi', 'Prix pour 20 personnes minimum, puis supplément par personne. 1 portion par personne.', '[]'::jsonb, '{"mode": "stand", "base": 3200, "min": 20, "per_pers": 160}'::jsonb, null, 134),
('bb-poke', 'Stands', 'Stand poké', 'Prix pour 20 personnes minimum, puis supplément par personne. 1 portion par personne.', '[]'::jsonb, '{"mode": "stand", "base": 3400, "min": 20, "per_pers": 170}'::jsonb, null, 135),
('bb-fromage', 'Stands', 'Stand fromagerie', 'Prix pour 20 personnes minimum, puis supplément par personne. 1 portion par personne.', '[]'::jsonb, '{"mode": "stand", "base": 3500, "min": 20, "per_pers": 170}'::jsonb, null, 136),
('bb-tiramisu', 'Stands', 'Stand tiramisu', 'Prix pour 20 personnes minimum, puis supplément par personne. 1 portion par personne.', '[]'::jsonb, '{"mode": "stand", "base": 3400, "min": 20, "per_pers": 170}'::jsonb, null, 137),
('bb-glace', 'Stands', 'Stand glace', 'Prix pour 20 personnes minimum, puis supplément par personne. 1 portion par personne.', '[]'::jsonb, '{"mode": "stand", "base": 3500, "min": 20, "per_pers": 175}'::jsonb, 'Mondolina', 138),
('bb-peau', 'Ateliers créatifs', 'Peinture à l''eau sur papier', 'Prix par enfant · fournitures + 1 animatrice pour 10 enfants + tables basses et coussins dans le thème.', '[]'::jsonb, '{"mode": "par_enfant", "price": 150}'::jsonb, 'Bohemia', 139),
('bb-pacry', 'Ateliers créatifs', 'Peinture acrylique sur toile', 'Prix par enfant · fournitures + 1 animatrice pour 10 enfants + tables basses et coussins dans le thème.', '[]'::jsonb, '{"mode": "par_enfant", "price": 250}'::jsonb, 'Bohemia', 140),
('bb-perlage', 'Ateliers créatifs', 'Perlage', 'Prix par enfant · fournitures + 1 animatrice pour 10 enfants + tables basses et coussins dans le thème.', '[]'::jsonb, '{"mode": "par_enfant", "price": 200}'::jsonb, 'Bohemia', 141),
('bb-recyc', 'Ateliers créatifs', 'Recyclage', 'Prix par enfant · fournitures + 1 animatrice pour 10 enfants + tables basses et coussins dans le thème.', '[]'::jsonb, '{"mode": "par_enfant", "price": 180}'::jsonb, 'Bohemia', 142),
('bb-diy', 'Ateliers créatifs', 'Atelier DIY : casquette ou tote bag (au choix)', 'Prix par enfant · fournitures + 1 animatrice pour 10 enfants + tables basses et coussins dans le thème.', '[]'::jsonb, '{"mode": "par_enfant", "price": 300}'::jsonb, 'Bohemia', 143),
('bb-pbtable', 'Ateliers créatifs', 'Painting board sur table', 'Forfait (location du tableau).', '[]'::jsonb, '{"mode": "forfait", "price": 1500}'::jsonb, 'Bohemia', 144),
('bb-pbmur', 'Ateliers créatifs', 'Painting board sur tableau 1,20 m × 1,60 m', 'Forfait (location du tableau).', '[]'::jsonb, '{"mode": "forfait", "price": 1500}'::jsonb, 'Bohemia', 145)
on conflict (code) do nothing;

-- Rattache le prestataire quand il existe déjà dans « Fournisseurs »
update public.formulas f set supplier_id = s.id
from public.suppliers s
where f.supplier_id is null and f.made_by is not null and f.made_by not like 'Bohemia%'
  and s.name ilike split_part(f.made_by, ' ', 1) || '%';
