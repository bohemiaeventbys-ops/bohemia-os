-- 23 · Catalogue des panneaux : 45 panneaux 3D gris (30 lettres A→P et A1→A14, 15 orientaux MDF)
--      + 14 panneaux MDF décorés (PAN-M01 → PAN-M14)
-- Photos fixes du site : public/catalogue/panneaux/ (chemin « /catalogue/… » dans photo_path).
-- Quantité 1 par panneau (à corriger au dépôt). Épaisseur 1 à 2 cm (3 max), habillage vinyle possible.
-- Sans risque si collé deux fois : un panneau déjà présent (même code) n'est pas recréé.

insert into public.stock_items (code, name, category_id, material, shape, dimensions, photo_path, themes, color, qty_good, unit, notes)
select v.code, v.name, (select id from public.stock_categories where name = 'Panneaux & estrades'),
       v.material, v.shape, v.dimensions, v.photo_path, v.themes::text[], 'Brut (à habiller)', 1, 'pièce',
       'Épaisseur 1 à 2 cm (3 cm max). Habillage vinyle possible.'
from (values
  ('PAN-A', 'Panneau A', 'Forex', 'arche', '95 × 190 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-a.jpg', '{}'),
  ('PAN-B', 'Panneau B', 'Forex', 'arche', '90 × 185 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-b.jpg', '{}'),
  ('PAN-C', 'Panneau C', 'Forex', 'arche', '105 × 200 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-c.jpg', '{}'),
  ('PAN-D', 'Panneau D', 'Forex', 'arche', '95 × 190 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-d.jpg', '{}'),
  ('PAN-E', 'Panneau E', 'Forex', 'rectangle', '115 × 200 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-e.jpg', '{}'),
  ('PAN-F', 'Panneau F', 'Forex', 'rectangle', '105 × 190 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-f.jpg', '{}'),
  ('PAN-G', 'Panneau G', 'MDF', 'rectangle', '135 × 210 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-g.jpg', '{}'),
  ('PAN-H', 'Panneau H', 'Forex', 'rectangle', '115 × 205 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-h.jpg', '{}'),
  ('PAN-I', 'Panneau I', 'Forex', 'rectangle', '115 × 200 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-i.jpg', '{}'),
  ('PAN-J', 'Panneau J', 'Forex', 'rectangle', '70 × 180 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-j.jpg', '{}'),
  ('PAN-K', 'Panneau K', 'Forex', 'rectangle', '108 × 205 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-k.jpg', '{}'),
  ('PAN-L', 'Panneau L', 'MDF', 'rectangle', '138 × 206 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-l.jpg', '{}'),
  ('PAN-M', 'Panneau M', 'MDF', 'rectangle', '140 × 207 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-m.jpg', '{}'),
  ('PAN-N', 'Panneau N', 'MDF', 'rectangle', '161 × 208 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-n.jpg', '{}'),
  ('PAN-O', 'Panneau O', 'Forex', 'arche', '75 × 145 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-o.jpg', '{}'),
  ('PAN-P', 'Panneau P', 'Forex', 'arche', '110 × 200 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-p.jpg', '{}'),
  ('PAN-A1', 'Panneau A1', 'Forex', 'quart darche', '70 × 180 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-a1.jpg', '{}'),
  ('PAN-A2', 'Panneau A2', 'Forex', 'festonné', '85 × 170 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-a2.jpg', '{}'),
  ('PAN-A3', 'Panneau A3', 'Forex', 'festonné', '120 × 190 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-a3.jpg', '{}'),
  ('PAN-A4', 'Panneau A4', 'Forex', 'biseauté', '90 × 187 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-a4.jpg', '{}'),
  ('PAN-A5', 'Panneau A5', 'Forex', 'biseauté', '90 × 178 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-a5.jpg', '{}'),
  ('PAN-A6', 'Panneau A6', 'Forex', 'biseauté', '65 × 140 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-a6.jpg', '{}'),
  ('PAN-A7', 'Panneau A7', 'Forex', 'pans coupés', '103 × 176 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-a7.jpg', '{}'),
  ('PAN-A8', 'Panneau A8', 'Forex', 'demi-cercle', 'hauteur 75 cm · largeur à mesurer', '/catalogue/panneaux/lettre-a8.jpg', '{}'),
  ('PAN-A9', 'Panneau A9', 'Forex', 'quart darche', '52 × 108 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-a9.jpg', '{}'),
  ('PAN-A10', 'Panneau A10', 'Forex', 'nuage', 'hauteur 151 cm · largeur à mesurer', '/catalogue/panneaux/lettre-a10.jpg', '{}'),
  ('PAN-A11', 'Panneau A11', 'Forex', 'arche', '70 × 90 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-a11.jpg', '{}'),
  ('PAN-A12', 'Panneau A12', 'Forex', 'quart darche', 'hauteur 160 cm · largeur à mesurer', '/catalogue/panneaux/lettre-a12.jpg', '{}'),
  ('PAN-A13', 'Panneau A13', 'Forex', 'biseauté', 'hauteur 145 cm · largeur à mesurer', '/catalogue/panneaux/lettre-a13.jpg', '{}'),
  ('PAN-A14', 'Panneau A14', 'Forex', 'arche ouverte', 'hauteur 145 cm · largeur à mesurer', '/catalogue/panneaux/lettre-a14.jpg', '{}'),
  ('PAN-OR01', 'Panneau oriental 01 — Sommet arrondi 1', 'MDF', 'dôme', '100 × 179 cm (largeur × hauteur)', '/catalogue/panneaux/oriental-01.jpg', '{Ramadan}'),
  ('PAN-OR02', 'Panneau oriental 02 — Sommet à ressaut', 'MDF', 'dôme', '103 × 198 cm (largeur × hauteur)', '/catalogue/panneaux/oriental-02.jpg', '{Ramadan}'),
  ('PAN-OR03', 'Panneau oriental 03 — Angles supérieurs arrondis', 'MDF', 'arche', '100 × 195 cm (largeur × hauteur)', '/catalogue/panneaux/oriental-03.jpg', '{Ramadan}'),
  ('PAN-OR04', 'Panneau oriental 04 — Sommet arrondi 2', 'MDF', 'dôme', '90 × 165 cm (largeur × hauteur)', '/catalogue/panneaux/oriental-04.jpg', '{Ramadan}'),
  ('PAN-OR05', 'Panneau oriental 05 — Sommet arrondi 3', 'MDF', 'dôme', '85 × 155 cm (largeur × hauteur)', '/catalogue/panneaux/oriental-05.jpg', '{Ramadan}'),
  ('PAN-OR06', 'Panneau oriental 06 — Sommet pointu 1', 'MDF', 'oriental', '100 × 180 cm (largeur × hauteur)', '/catalogue/panneaux/oriental-06.jpg', '{Ramadan}'),
  ('PAN-OR07', 'Panneau oriental 07 — Sommet pointu 2', 'MDF', 'oriental', '110 × 183 cm (largeur × hauteur)', '/catalogue/panneaux/oriental-07.jpg', '{Ramadan}'),
  ('PAN-OR08', 'Panneau oriental 08 — Sommet pointu 3', 'MDF', 'oriental', '114 × 203 cm (largeur × hauteur)', '/catalogue/panneaux/oriental-08.jpg', '{Ramadan}'),
  ('PAN-OR09', 'Panneau oriental 09 — Sommet pointu 4', 'MDF', 'oriental', '85 × 170 cm (largeur × hauteur)', '/catalogue/panneaux/oriental-09.jpg', '{Ramadan}'),
  ('PAN-OR10', 'Panneau oriental 10 — Huit ouvertures', 'MDF', 'rectangle ajouré', 'hauteur 200 cm · largeur à mesurer', '/catalogue/panneaux/oriental-10.jpg', '{Ramadan}'),
  ('PAN-OR11', 'Panneau oriental 11 — Six cadres', 'MDF', 'rectangle', '230 × 200 cm (largeur × hauteur)', '/catalogue/panneaux/oriental-11.jpg', '{Ramadan}'),
  ('PAN-OR12', 'Panneau oriental 12 — Ajouré oriental 1', 'MDF', 'oriental ajouré', 'à mesurer', '/catalogue/panneaux/oriental-12.jpg', '{Ramadan}'),
  ('PAN-OR13', 'Panneau oriental 13 — Ajouré oriental 2', 'MDF', 'oriental ajouré', 'à mesurer', '/catalogue/panneaux/oriental-13.jpg', '{Ramadan}'),
  ('PAN-OR14', 'Panneau oriental 14 — Grand rectangle lisse', 'MDF', 'rectangle', '200 × 250 cm (largeur × hauteur)', '/catalogue/panneaux/oriental-14.jpg', '{Ramadan}'),
  ('PAN-OR15', 'Panneau oriental 15 — Grand rectangle ajouré', 'MDF', 'rectangle ajouré', '200 × 250 cm (largeur × hauteur)', '/catalogue/panneaux/oriental-15.jpg', '{Ramadan}')
) as v(code, name, material, shape, dimensions, photo_path, themes)
where not exists (select 1 from public.stock_items s where upper(s.code) = upper(v.code));

-- 14 panneaux MDF 3D décorés (ajoutés le 1er déc). Dimensions à mesurer au dépôt.
insert into public.stock_items (code, name, category_id, material, shape, color, dimensions, photo_path, qty_good, unit, notes)
select v.code, v.name, (select id from public.stock_categories where name = 'Panneaux & estrades'),
       'MDF', v.shape, v.color, 'à mesurer', v.photo_path, 1, 'pièce',
       'Panneau MDF 3D. Habillage vinyle possible.'
from (values
  ('PAN-M01', 'Panneau MDF 01 — Vague lilas pailletée', 'vague', 'Lilas, fond paillettes violet', '/catalogue/panneaux/mdf-01.jpg'),
  ('PAN-M02', 'Panneau MDF 02 — Nuage jaune vichy', 'nuage', 'Jaune, fond vichy jaune', '/catalogue/panneaux/mdf-02.jpg'),
  ('PAN-M03', 'Panneau MDF 03 — Portique bleu', 'cadre ouvert', 'Bleu roi', '/catalogue/panneaux/mdf-03.jpg'),
  ('PAN-M04', 'Panneau MDF 04 — Niche arche à étagères', 'arche', 'Beige', '/catalogue/panneaux/mdf-04.jpg'),
  ('PAN-M05', 'Panneau MDF 05 — Niches orientales turquoise', 'rectangle à niches', 'Blanc, niches turquoise', '/catalogue/panneaux/mdf-05.jpg'),
  ('PAN-M06', 'Panneau MDF 06 — Mur à étagères bois', 'rectangle', 'Beige, étagères bois', '/catalogue/panneaux/mdf-06.jpg'),
  ('PAN-M07', 'Panneau MDF 07 — Panneau à moulure', 'rectangle', 'Crème', '/catalogue/panneaux/mdf-07.jpg'),
  ('PAN-M08', 'Panneau MDF 08 — Panneau fenêtre à volets', 'rectangle', 'Beige', '/catalogue/panneaux/mdf-08.jpg'),
  ('PAN-M09', 'Panneau MDF 09 — Arche à gradins', 'arche ouverte', 'Beige', '/catalogue/panneaux/mdf-09.jpg'),
  ('PAN-M10', 'Panneau MDF 10 — Arche rose toile de Jouy', 'arche', 'Rose, fond toile de Jouy', '/catalogue/panneaux/mdf-10.jpg'),
  ('PAN-M11', 'Panneau MDF 11 — Moucharabieh à étagères', 'rectangle ajouré', 'Crème', '/catalogue/panneaux/mdf-11.jpg'),
  ('PAN-M12', 'Panneau MDF 12 — Treillis vert', 'rectangle ajouré', 'Vert d''eau', '/catalogue/panneaux/mdf-12.jpg'),
  ('PAN-M13', 'Panneau MDF 13 — Arche treillis verte', 'arche ouverte', 'Vert d''eau', '/catalogue/panneaux/mdf-13.jpg'),
  ('PAN-M14', 'Panneau MDF 14 — Niche festonnée rose et verte', 'arche à étagères', 'Rose et vert, papier peint fleuri', '/catalogue/panneaux/mdf-14.jpg')
) as v(code, name, shape, color, photo_path)
where not exists (select 1 from public.stock_items s where upper(s.code) = upper(v.code));
