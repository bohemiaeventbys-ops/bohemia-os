-- Paniers & corbeilles (inventaire du 6 déc) + vase torsadé. Photo seule + photo du lot en carrousel.
insert into public.stock_categories (name, icon, color, sort_order)
select 'Paniers & corbeilles', 'box', 'clay', 72 where not exists (select 1 from public.stock_categories where name = 'Paniers & corbeilles');
insert into public.stock_categories (name, icon, color, sort_order)
select 'Vases & contenants', 'vase', 'teal', 70 where not exists (select 1 from public.stock_categories where name = 'Vases & contenants');

insert into public.stock_items (code, name, category_id, color, material, qty_good, unit, photo_path, photo_paths, notes)
select v.code, v.name, (select id from public.stock_categories c where c.name = v.cat limit 1),
       v.color, v.material, v.qty, 'pièce', v.p1, v.p2::text[], nullif(v.note, '')
from (values
  ('PAN-01', 'Grand panier en osier à anse', 'Paniers & corbeilles', 'Naturel', 'Osier', 10, '/catalogue/paniers/pan-01-1.jpg', '{/catalogue/paniers/pan-01-2.jpg}', 'Bord large tressé, anse torsadée. Quantité à vérifier au dépôt.'),
  ('PAN-02', 'Petit panier en osier à anse', 'Paniers & corbeilles', 'Naturel', 'Osier', 1, '/catalogue/paniers/pan-02-1.jpg', '{}', 'Anse fine, tressage ajouré.'),
  ('PAN-03-G', 'Panier à ruban · grand', 'Paniers & corbeilles', 'Naturel, ruban bleu-gris', 'Paille', 1, '/catalogue/paniers/pan-03-g-1.jpg', '{/catalogue/paniers/pan-03-g-2.jpg}', ''),
  ('PAN-03-M', 'Panier à ruban · moyen', 'Paniers & corbeilles', 'Naturel, ruban bleu-gris', 'Paille', 1, '/catalogue/paniers/pan-03-m-1.jpg', '{/catalogue/paniers/pan-03-m-2.jpg,/catalogue/paniers/pan-03-m-3.jpg}', ''),
  ('PAN-03-P', 'Panier à ruban · petit', 'Paniers & corbeilles', 'Naturel, ruban bleu-gris', 'Paille', 1, '/catalogue/paniers/pan-03-p-1.jpg', '{/catalogue/paniers/pan-03-p-2.jpg}', ''),
  ('COR-01', 'Corbeille rectangulaire', 'Paniers & corbeilles', 'Naturel', 'Paille tressée', 4, '/catalogue/paniers/cor-01-1.jpg', '{/catalogue/paniers/cor-01-2.jpg}', ''),
  ('PAN-04', 'Panier ventru naturel', 'Paniers & corbeilles', 'Naturel', 'Jonc de mer', 3, '/catalogue/paniers/pan-04-1.jpg', '{/catalogue/paniers/pan-04-2.jpg}', ''),
  ('PAN-05', 'Panier ventru bicolore', 'Paniers & corbeilles', 'Brun foncé et paille', 'Jonc de mer', 1, '/catalogue/paniers/pan-05-1.jpg', '{}', 'Chevrons brun foncé.'),
  ('BAB-01', 'Panier brodé « it''s a Boy »', 'Paniers & corbeilles', 'Naturel, bleu ciel', 'Paille', 1, '/catalogue/paniers/bab-01-1.jpg', '{}', 'Baby shower garçon.'),
  ('BAB-02', 'Panier brodé « Baby Girl »', 'Paniers & corbeilles', 'Naturel, rose poudré', 'Paille', 1, '/catalogue/paniers/bab-02-1.jpg', '{}', 'Baby shower fille.'),
  ('NID-01', 'Nid décoratif en fibres', 'Paniers & corbeilles', 'Naturel', 'Fibre de coco', 13, '/catalogue/paniers/nid-01-1.jpg', '{/catalogue/paniers/nid-01-2.jpg}', ''),
  ('VAS-10', 'Vase torsadé col long', 'Vases & contenants', 'Transparent', 'Verre', 28, '/catalogue/paniers/vas-10-1.jpg', '{/catalogue/paniers/vas-10-2.jpg}', '')
) as v(code, name, cat, color, material, qty, p1, p2, note)
where not exists (select 1 from public.stock_items s where upper(s.code) = upper(v.code));
