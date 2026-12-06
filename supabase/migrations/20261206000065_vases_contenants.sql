-- Vases & contenants : 1 article par modèle (photo seule + photo du lot en carrousel).
-- Quantité = nombre d'articles sur la photo du lot (vases roses : 10 modèles différents, 1 de chaque).
insert into public.stock_categories (name, icon, color, sort_order)
select 'Vases & contenants', 'vase', 'teal', 70 where not exists (select 1 from public.stock_categories where name = 'Vases & contenants');

insert into public.stock_items (code, name, category_id, color, material, qty_good, unit, photo_path, photo_paths)
select v.code, v.name, (select id from public.stock_categories c where c.name = 'Vases & contenants' limit 1),
       v.color, v.material, v.qty, 'pièce', v.photo_path, v.photo_paths::text[]
from (values
  ('VAS-01', 'Vase blanc à anneaux', 'Blanc', 'Céramique', 2, '/catalogue/vases/vas-01-1.jpg', '{/catalogue/vases/vas-01-2.jpg}'),
  ('BOU-01', 'Bougeoir verre lisse', 'Transparent', 'Verre', 2, '/catalogue/vases/bou-01-1.jpg', '{/catalogue/vases/bou-01-2.jpg}'),
  ('BOU-02', 'Bougeoir verre strié', 'Transparent', 'Verre', 3, '/catalogue/vases/bou-02-1.jpg', '{/catalogue/vases/bou-02-2.jpg}'),
  ('BOU-03', 'Bougeoir verre ciselé', 'Transparent', 'Verre', 3, '/catalogue/vases/bou-03-1.jpg', '{/catalogue/vases/bou-03-2.jpg}'),
  ('BOU-04', 'Bougeoir verre classique', 'Transparent', 'Verre', 3, '/catalogue/vases/bou-04-1.jpg', '{/catalogue/vases/bou-04-2.jpg}'),
  ('VAS-02', 'Vase tulipe verre', 'Transparent', 'Verre', 6, '/catalogue/vases/vas-02-1.jpg', '{/catalogue/vases/vas-02-2.jpg}'),
  ('VAS-03', 'Bouteille verte à motifs ronds', 'Vert', 'Verre', 3, '/catalogue/vases/vas-03-1.jpg', '{/catalogue/vases/vas-03-2.jpg}'),
  ('VAS-04', 'Bouteille verte losanges', 'Vert', 'Verre', 3, '/catalogue/vases/vas-04-1.jpg', '{/catalogue/vases/vas-04-2.jpg}'),
  ('VAS-05', 'Vase vert côtelé', 'Vert', 'Verre', 3, '/catalogue/vases/vas-05-1.jpg', '{/catalogue/vases/vas-05-2.jpg}'),
  ('POT-01', 'Pot beige à anses', 'Beige', 'Terre cuite', 8, '/catalogue/vases/pot-01-1.jpg', '{/catalogue/vases/pot-01-2.jpg}'),
  ('POT-02', 'Pot terracotta à anses', 'Terracotta', 'Terre cuite', 4, '/catalogue/vases/pot-02-1.jpg', '{/catalogue/vases/pot-02-2.jpg}'),
  ('VAS-06', 'Vase boule strié', 'Transparent', 'Verre', 15, '/catalogue/vases/vas-06-1.jpg', '{/catalogue/vases/vas-06-2.jpg}'),
  ('TAS-01', 'Tasse verre à anse métal', 'Transparent', 'Verre', 9, '/catalogue/vases/tas-01-1.jpg', '{/catalogue/vases/tas-01-2.jpg}'),
  ('ROS-01', 'Vase rose bouteille striée haute', 'Rose', 'Verre', 1, '/catalogue/vases/ros-01-1.jpg', '{/catalogue/vases/ros-01-2.jpg}'),
  ('ROS-02', 'Vase rose losanges haut', 'Rose', 'Verre', 1, '/catalogue/vases/ros-02-1.jpg', '{/catalogue/vases/ros-02-2.jpg}'),
  ('ROS-03', 'Vase rose bouteille striée', 'Rose', 'Verre', 1, '/catalogue/vases/ros-03-1.jpg', '{/catalogue/vases/ros-03-2.jpg}'),
  ('ROS-04', 'Vase rose hexagonal', 'Rose', 'Verre', 1, '/catalogue/vases/ros-04-1.jpg', '{/catalogue/vases/ros-04-2.jpg}'),
  ('ROS-05', 'Vase rose petit strié', 'Rose', 'Verre', 1, '/catalogue/vases/ros-05-1.jpg', '{/catalogue/vases/ros-05-2.jpg}'),
  ('ROS-06', 'Vase rose goutte', 'Rose', 'Verre', 1, '/catalogue/vases/ros-06-1.jpg', '{/catalogue/vases/ros-06-2.jpg}'),
  ('ROS-07', 'Vase rose boule nid dabeille', 'Rose', 'Verre', 1, '/catalogue/vases/ros-07-1.jpg', '{/catalogue/vases/ros-07-2.jpg}'),
  ('VAS-07', 'Bouteille bleue', 'Bleu', 'Céramique', 6, '/catalogue/vases/vas-07-1.jpg', '{/catalogue/vases/vas-07-2.jpg}'),
  ('VAS-08', 'Vase strié haut', 'Transparent', 'Verre', 5, '/catalogue/vases/vas-08-1.jpg', '{/catalogue/vases/vas-08-2.jpg}'),
  ('VAS-09', 'Vase noir double boule', 'Noir', 'Céramique', 5, '/catalogue/vases/vas-09-1.jpg', '{/catalogue/vases/vas-09-2.jpg}'),
  ('BOL-01', 'Bol carré verre', 'Transparent', 'Verre', 6, '/catalogue/vases/bol-01-1.jpg', '{/catalogue/vases/bol-01-2.jpg}'),
  ('ROS-08', 'Vase rose boule à facettes', 'Rose', 'Verre', 1, '/catalogue/vases/ros-08-1.jpg', '{/catalogue/vases/ros-08-2.jpg}'),
  ('ROS-09', 'Vase rose petit losanges', 'Rose', 'Verre', 1, '/catalogue/vases/ros-09-1.jpg', '{/catalogue/vases/ros-09-2.jpg}'),
  ('ROS-10', 'Vase rose large strié', 'Rose', 'Verre', 1, '/catalogue/vases/ros-10-1.jpg', '{/catalogue/vases/ros-10-2.jpg}')
) as v(code, name, color, material, qty, photo_path, photo_paths)
where not exists (select 1 from public.stock_items s where upper(s.code) = upper(v.code));
