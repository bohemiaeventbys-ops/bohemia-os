-- 9 déc (photos de la propriétaire) : table basse palette bois (×4) et comptoirs de stand.
insert into public.stock_items (code, name, category_id, color, material, dimensions, qty_good, unit, photo_path, photo_paths, notes)
select v.code, v.name, (select id from public.stock_categories c where c.name = v.cat limit 1),
       v.color, v.material, nullif(v.dims, ''), v.qty, 'pièce', v.p1, v.p2::text[], nullif(v.note, '')
from (values
  ('TAB-34', 'Table basse palette bois', 'Tables & mobilier', 'Bois naturel', 'Bois', '160 × 80 cm, hauteur 22 cm', 4, '/catalogue/materiel/tab-34-1.jpg', '{}', ''),
  ('STA-09', 'Comptoir cannelé blanc · rond marron, 6 trous', 'Stands', 'Blanc, rond marron', 'Bois', '', 1, '/catalogue/materiel/sta-09-1.jpg', '{}', ''),
  ('STA-10', 'Comptoir cannelé blanc « Hot Dog »', 'Stands', 'Blanc', 'Bois', '', 1, '/catalogue/materiel/sta-10-1.jpg', '{}', ''),
  ('STA-11', 'Comptoir cannelé blanc · 6 trous', 'Stands', 'Blanc', 'Bois', '', 1, '/catalogue/materiel/sta-11-1.jpg', '{}', ''),
  ('STA-12', 'Comptoir cannelé « Crêpes » · plateau bois', 'Stands', 'Blanc, plateau bois', 'Bois', '', 1, '/catalogue/materiel/sta-12-1.jpg', '{}', 'Plateau bois avec trou rond et 6 trous'),
  ('STA-13', 'Comptoir blanc à panneau · 5 trous', 'Stands', 'Blanc', 'Bois', '', 1, '/catalogue/materiel/sta-13-1.jpg', '{}', ''),
  ('STA-14', 'Comptoir blanc à panneau (simple)', 'Stands', 'Blanc', 'Bois', '', 2, '/catalogue/materiel/sta-14-1.jpg', '{/catalogue/materiel/sta-14-2.jpg}', ''),
  ('STA-15', 'Comptoir blanc à panneau · façade grille', 'Stands', 'Blanc', 'Bois', '', 1, '/catalogue/materiel/sta-15-1.jpg', '{}', ''),
  ('STA-16', 'Stand bonbons mural « Sweets & Chips » (9 cases)', 'Stands', 'Blanc, lettres pastel', 'Bois', '', 1, '/catalogue/materiel/sta-16-1.jpg', '{}', '')
) as v(code, name, cat, color, material, dims, qty, p1, p2, note)
where not exists (select 1 from public.stock_items s where upper(s.code) = upper(v.code));
