-- 9 déc soir : rubrique « Supports à gâteau et plateaux » (nom choisi par la propriétaire) + 9 plateaux et supports en bois.
-- La rubrique existante « Supports à gâteau » est renommée (ses articles SUP-1…31 restent dedans) ; sinon elle est créée.
update public.stock_categories set name = 'Supports à gâteau et plateaux'
where name = 'Supports à gâteau' and not exists (select 1 from public.stock_categories where name = 'Supports à gâteau et plateaux');
insert into public.stock_categories (name, icon, color, sort_order)
select 'Supports à gâteau et plateaux', 'box', 'ochre', 72
where not exists (select 1 from public.stock_categories where name = 'Supports à gâteau et plateaux');

insert into public.stock_items (code, name, category_id, color, material, qty_good, unit, photo_path, photo_paths, notes)
select v.code, v.name, (select id from public.stock_categories c where c.name = 'Supports à gâteau et plateaux' limit 1),
       v.color, 'Bois', v.qty, 'pièce', v.p1, '{}'::text[], nullif(v.note, '')
from (values
  ('SUP-32', 'Présentoir rond en bois sur pied', 'Bois naturel', 1, '/catalogue/materiel/sup-32-1.jpg', ''),
  ('SUP-33', 'Petit plateau rectangulaire en bois foncé', 'Bois foncé', 1, '/catalogue/materiel/sup-33-1.jpg', ''),
  ('SUP-34', 'Plateau rectangulaire en bois avec poignées', 'Bois clair', 1, '/catalogue/materiel/sup-34-1.jpg', ''),
  ('SUP-35', 'Plateau rond en bois patiné', 'Bois patiné', 1, '/catalogue/materiel/sup-35-1.jpg', ''),
  ('SUP-36', 'Planche rectangulaire en bois avec manche', 'Bois brut', 1, '/catalogue/materiel/sup-36-1.jpg', ''),
  ('SUP-37', 'Bac rectangulaire en bois clair', 'Bois clair', 1, '/catalogue/materiel/sup-37-1.jpg', ''),
  ('SUP-38', 'Coupelle ronde en bois', 'Bois naturel', 2, '/catalogue/materiel/sup-38-1.jpg', ''),
  ('SUP-39', 'Plateau rond en bois avec manche', 'Bois foncé', 1, '/catalogue/materiel/sup-39-1.jpg', ''),
  ('SUP-40', 'Plateau compartimenté en bois foncé (6 cases)', 'Bois foncé', 1, '/catalogue/materiel/sup-40-1.jpg', 'Quantité à confirmer')
) as v(code, name, color, qty, p1, note)
where not exists (select 1 from public.stock_items s where upper(s.code) = upper(v.code));
