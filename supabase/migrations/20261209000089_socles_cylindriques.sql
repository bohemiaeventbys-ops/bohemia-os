-- 9 déc (inventaire de la propriétaire) : les socles cylindriques blancs remplacent l'ancien « Cylindre blanc » (TAB-14).
-- TAB-14 n'est pas effacé (il peut être sur d'anciens événements) : il est retiré de la liste (is_active = false).
update public.stock_items set is_active = false, updated_at = now() where upper(code) = 'TAB-14';

insert into public.stock_items (code, name, category_id, color, material, dimensions, qty_good, unit, photo_path, photo_paths, notes)
select v.code, v.name, (select id from public.stock_categories c where c.name = 'Tables & mobilier' limit 1),
       'Blanc', 'Bois', v.dims, v.qty, 'pièce', v.p1, '{}'::text[], null
from (values
  ('TAB-35', 'Socle cylindrique blanc 40-41 × 78 cm', '40-41 × 78 cm', 2, '/catalogue/materiel/tab-35-1.jpg'),
  ('TAB-36', 'Socle cylindrique blanc 44 × 60 cm', '44 × 60 cm', 1, '/catalogue/materiel/tab-36-1.jpg'),
  ('TAB-37', 'Socle cylindrique blanc 48 × 74 cm', '48 × 74 cm', 1, '/catalogue/materiel/tab-37-1.jpg'),
  ('TAB-38', 'Socle cylindrique blanc 85 × 43 cm', '85 × 43 cm', 1, '/catalogue/materiel/tab-38-1.jpg')
) as v(code, name, dims, qty, p1)
where not exists (select 1 from public.stock_items s where upper(s.code) = upper(v.code));
