-- 6 déc : grand chevalet (nouvelle photo sur l'article existant), barre lumineuse 5 boules, miroir carré blanc.
update public.stock_items set photo_paths = array_append(photo_paths, '/catalogue/materiel/dec-09-2.jpg')
where upper(code) = 'DEC-09' and not ('/catalogue/materiel/dec-09-2.jpg' = any (photo_paths));

insert into public.stock_items (code, name, category_id, color, material, qty_good, unit, photo_path, photo_paths, notes)
select v.code, v.name, (select id from public.stock_categories c where c.name = v.cat limit 1), v.color, v.material, 1, 'pièce', v.p1, '{}', 'Quantité à confirmer.'
from (values
  ('LUM-01', 'Barre lumineuse 5 boules (style loge)', 'Lumières', 'Chromé, boules blanches', 'Métal et verre', '/catalogue/materiel/lum-loge-1.jpg'),
  ('MIR-01', 'Miroir carré cadre blanc', 'Décoration', 'Blanc', 'Bois et miroir', '/catalogue/materiel/mir-carre-1.jpg')
) as v(code, name, cat, color, material, p1)
where not exists (select 1 from public.stock_items s where upper(s.code) = upper(v.code));
