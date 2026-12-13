-- 9 déc soir (rangement demandé par la propriétaire) : ours et peluches → « Peluches » ; moquettes → « Moquette et tapis » ; le reste → Décoration.
insert into public.stock_categories (name, icon, color, sort_order)
select 'Peluches', 'gift', 'plum', 82 where not exists (select 1 from public.stock_categories where name = 'Peluches');
insert into public.stock_categories (name, icon, color, sort_order)
select 'Moquette et tapis', 'box', 'mist', 84 where not exists (select 1 from public.stock_categories where name = 'Moquette et tapis');

-- Peluches d'hier (lion, tricératops, singe, éléphant) rangées dans « Peluches » ; 2e photo de l'éléphant.
update public.stock_items set category_id = (select id from public.stock_categories where name = 'Peluches' limit 1)
where upper(code) in ('DEC-23','DEC-24','DEC-25','DEC-26');
update public.stock_items set photo_paths = array_append(coalesce(photo_paths,'{}'), '/catalogue/materiel/dec-26-2.jpg')
where upper(code) = 'DEC-26' and not ('/catalogue/materiel/dec-26-2.jpg' = any(coalesce(photo_paths,'{}')));

-- Moquettes (déjà créées hier) rangées dans « Moquette et tapis » + nouvelle photo.
update public.stock_items set category_id = (select id from public.stock_categories where name = 'Moquette et tapis' limit 1)
where upper(code) in ('TIS-01','TIS-02');
update public.stock_items set photo_paths = array_append(coalesce(photo_paths,'{}'), '/catalogue/materiel/' || lower(code) || '-2.jpg')
where upper(code) in ('TIS-01','TIS-02') and not (('/catalogue/materiel/' || lower(code) || '-2.jpg') = any(coalesce(photo_paths,'{}')));

insert into public.stock_items (code, name, category_id, color, material, qty_good, unit, photo_path, photo_paths, notes)
select v.code, v.name, (select id from public.stock_categories c where c.name = v.cat limit 1),
       v.color, v.mat, v.qty, 'pièce', v.p1, '{}'::text[], nullif(v.note, '')
from (values
  ('PEL-01', 'Grand ours brun doré', 'Peluches', 'Brun doré', 'Peluche', 1, '/catalogue/materiel/pel-01-1.jpg', ''),
  ('PEL-02', 'Ours en peluche marron (nœud bleu)', 'Peluches', 'Marron', 'Peluche', 5, '/catalogue/materiel/pel-02-1.jpg', ''),
  ('PEL-03', 'Ourson crème aux coussinets cœur', 'Peluches', 'Crème', 'Peluche', 6, '/catalogue/materiel/pel-03-1.jpg', ''),
  ('PEL-04', 'Lapin en peluche crème', 'Peluches', 'Crème', 'Peluche', 2, '/catalogue/materiel/pel-04-1.jpg', ''),
  ('DEC-27', 'Abat-jour fuchsia à franges écrues', 'Décoration', 'Fuchsia', 'Velours', 1, '/catalogue/materiel/dec-27-1.jpg', ''),
  ('DEC-28', 'Abat-jour vert sauge à franges brunes', 'Décoration', 'Vert sauge', 'Velours', 1, '/catalogue/materiel/dec-28-1.jpg', ''),
  ('DEC-29', 'Boule à facettes argentée', 'Décoration', 'Argent', 'Miroir', 1, '/catalogue/materiel/dec-29-1.jpg', ''),
  ('DEC-30', 'Guirlande de boules en tissu beige', 'Décoration', 'Beige', 'Tissu', 1, '/catalogue/materiel/dec-30-1.jpg', 'Quantité à confirmer'),
  ('DEC-31', 'Tassbih Ramadan terracotta', 'Décoration', 'Terracotta', 'Tissu', 1, '/catalogue/materiel/dec-31-1.jpg', ''),
  ('DEC-32', 'Dessous de table rouge (petit modèle)', 'Décoration', 'Rouge', 'Velours', 2, '/catalogue/materiel/dec-32-1.jpg', ''),
  ('DEC-33', 'Dessous de table rouge (grand modèle)', 'Décoration', 'Rouge', 'Velours', 2, '/catalogue/materiel/dec-33-1.jpg', '')
) as v(code, name, cat, color, mat, qty, p1, note)
where not exists (select 1 from public.stock_items s where upper(s.code) = upper(v.code));
