-- 9 déc soir : inventaire de la propriétaire (3 lots de photos avec quantités).
-- Articles déjà présents : quantité et photo mises à jour (pas de doublon). Les autres sont ajoutés.

-- Grand chevalet bois naturel : 2 (DEC-09)
update public.stock_items set name = 'Grand chevalet en bois naturel', qty_good = 2,
  photo_paths = array_remove(array_prepend(photo_path, coalesce(photo_paths, '{}')), '/catalogue/materiel/dec-09-3.jpg'),
  photo_path = '/catalogue/materiel/dec-09-3.jpg', updated_at = now()
where upper(code) = 'DEC-09' and photo_path is distinct from '/catalogue/materiel/dec-09-3.jpg';

-- Petit chevalet en bois blanc : 18 (DEC-07)
update public.stock_items set name = 'Petit chevalet en bois blanc', qty_good = 18,
  photo_paths = array_remove(array_prepend(photo_path, coalesce(photo_paths, '{}')), '/catalogue/materiel/dec-07-3.jpg'),
  photo_path = '/catalogue/materiel/dec-07-3.jpg', updated_at = now()
where upper(code) = 'DEC-07' and photo_path is distinct from '/catalogue/materiel/dec-07-3.jpg';

-- Table basse rectangulaire bois 160 × 80 : 3, avec ses deux photos (TAB-34)
update public.stock_items set name = 'Table basse rectangulaire en bois', qty_good = 3,
  photo_path = '/catalogue/materiel/tab-34-2.jpg',
  photo_paths = array['/catalogue/materiel/tab-34-3.jpg', '/catalogue/materiel/tab-34-1.jpg'], updated_at = now()
where upper(code) = 'TAB-34' and photo_path is distinct from '/catalogue/materiel/tab-34-2.jpg';

-- Nouveaux articles
insert into public.stock_items (code, name, category_id, color, material, dimensions, qty_good, unit, photo_path, photo_paths, notes)
select v.code, v.name, (select id from public.stock_categories c where c.name = v.cat limit 1),
       nullif(v.color, ''), nullif(v.material, ''), nullif(v.dims, ''), v.qty, v.unit, v.p1, '{}'::text[], nullif(v.note, '')
from (values
  ('MET-01', 'Grand pied métallique à base rectangulaire', 'Structures & métal', 'Noir', 'Métal', '', 4, 'pièce', '/catalogue/materiel/met-01-1.jpg', ''),
  ('MET-02', 'Petit pied métallique à base rectangulaire', 'Structures & métal', 'Rouge', 'Métal', '', 1, 'pièce', '/catalogue/materiel/met-02-1.jpg', ''),
  ('MET-03', 'Pied métallique noir 1,60 m', 'Structures & métal', 'Noir', 'Métal', 'hauteur 1,60 m', 5, 'pièce', '/catalogue/materiel/met-03-1.jpg', ''),
  ('TAB-39', 'Socle cylindrique blanc à lattes 43 × 80 cm', 'Tables & mobilier', 'Blanc', 'Bois', '43 × 80 cm', 3, 'pièce', '/catalogue/materiel/tab-39-1.jpg', ''),
  ('TAB-40', 'Socle cylindrique cannelé blanc 40 × 80 cm', 'Tables & mobilier', 'Blanc', 'Bois', '40 × 80 cm', 2, 'pièce', '/catalogue/materiel/tab-40-1.jpg', ''),
  ('TAB-41', 'Socle rectangulaire bleu 37 × 90 cm', 'Tables & mobilier', 'Bleu ciel', 'Bois', 'L 37 cm, H 90 cm', 2, 'pièce', '/catalogue/materiel/tab-41-1.jpg', ''),
  ('DEC-21', 'Grand chevalet bleu', 'Décoration', 'Bleu', 'Bois', '', 1, 'pièce', '/catalogue/materiel/dec-21-1.jpg', ''),
  ('DEC-22', 'Boîte à pop-corn géante rose et blanc', 'Décoration', 'Rose et blanc', 'Bois', '', 2, 'pièce', '/catalogue/materiel/dec-22-1.jpg', ''),
  ('DEC-23', 'Peluche lion', 'Décoration', 'Fauve', 'Peluche', '', 1, 'pièce', '/catalogue/materiel/dec-23-1.jpg', ''),
  ('DEC-24', 'Peluche tricératops', 'Décoration', 'Orange', 'Peluche', '', 1, 'pièce', '/catalogue/materiel/dec-24-1.jpg', ''),
  ('DEC-25', 'Peluche singe', 'Décoration', 'Orange', 'Peluche', '', 1, 'pièce', '/catalogue/materiel/dec-25-1.jpg', ''),
  ('DEC-26', 'Peluche éléphant', 'Décoration', 'Gris', 'Peluche', '', 1, 'pièce', '/catalogue/materiel/dec-26-1.jpg', ''),
  ('LET-19', 'Lettres BABY (B × 2, A, Y)', 'Chiffres & lettres géantes', 'Blanc', 'Bois', '', 1, 'ensemble', '/catalogue/materiel/let-19-1.jpg', '1 ensemble = 4 lettres'),
  ('LET-20', 'Lettre décorative H', 'Chiffres & lettres géantes', 'Blanc', 'Bois', '', 1, 'pièce', '/catalogue/materiel/let-20-1.jpg', ''),
  ('LET-21', 'Lettre décorative O', 'Chiffres & lettres géantes', 'Blanc cassé', 'Bois', '', 1, 'pièce', '/catalogue/materiel/let-21-1.jpg', ''),
  ('LUM-04', 'Lampadaire vintage à franges', 'Lumières', 'Vert et doré', 'Métal, tissu', '', 1, 'pièce', '/catalogue/materiel/lum-04-1.jpg', ''),
  ('SAL-13', 'Parasol jaune et blanc', 'Salons & chaises', 'Jaune et blanc', 'Tissu', '', 3, 'pièce', '/catalogue/materiel/sal-13-1.jpg', ''),
  ('TIS-01', 'Rouleau de moquette bleu marine', 'Tissus & nappes', 'Bleu marine', 'Moquette', '', 1, 'rouleau', '/catalogue/materiel/tis-01-1.jpg', ''),
  ('TIS-02', 'Rouleau de moquette beige', 'Tissus & nappes', 'Beige', 'Moquette', '', 1, 'rouleau', '/catalogue/materiel/tis-02-1.jpg', ''),
  ('PAN-Q', 'Panneau rectangulaire en bois', 'Panneaux & estrades', 'Bois foncé', 'Bois', '', 3, 'pièce', '/catalogue/materiel/pan-q-1.jpg', ''),
  ('OUT-01', 'Bouteille de gaz', 'Outillage & machines', 'Orange', 'Métal', '', 2, 'pièce', '/catalogue/materiel/out-01-1.jpg', '')
) as v(code, name, cat, color, material, dims, qty, unit, p1, note)
where not exists (select 1 from public.stock_items s where upper(s.code) = upper(v.code));
