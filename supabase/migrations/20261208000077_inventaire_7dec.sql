-- Inventaire du 7 déc (photos de la propriétaire) : vaisselle, emballages, déco, néons, lumières, figurines polystyrène, ballons et gonfleurs, stand.
-- Une même photo envoyée plusieurs fois = un seul article. Le chiffre sur la photo = quantité.
update public.stock_categories set name = 'Ballons et gonfleurs' where name = 'Ballons'
  and not exists (select 1 from public.stock_categories where name = 'Ballons et gonfleurs');
insert into public.stock_categories (name, icon, color, sort_order)
select 'Vaisselle, plateaux et emballages', 'box', 'teal', 75 where not exists (select 1 from public.stock_categories where name = 'Vaisselle, plateaux et emballages');
insert into public.stock_categories (name, icon, color, sort_order)
select 'Stands', 'gift', 'rose', 95 where not exists (select 1 from public.stock_categories where name = 'Stands');
insert into public.stock_categories (name, icon, color, sort_order)
select 'Ballons et gonfleurs', 'balloon', 'plum', 90 where not exists (select 1 from public.stock_categories where name = 'Ballons et gonfleurs');
insert into public.stock_categories (name, icon, color, sort_order)
select 'Décoration', 'sparkles', 'rose', 80 where not exists (select 1 from public.stock_categories where name = 'Décoration');
insert into public.stock_categories (name, icon, color, sort_order)
select 'Lumières', 'light', 'ochre', 100 where not exists (select 1 from public.stock_categories where name = 'Lumières');
insert into public.stock_categories (name, icon, color, sort_order)
select 'Figurines polypro', 'shapes', 'plum', 30 where not exists (select 1 from public.stock_categories where name = 'Figurines polypro');

insert into public.stock_items (code, name, category_id, color, material, qty_good, unit, photo_path, photo_paths, notes)
select v.code, v.name, (select id from public.stock_categories c where c.name = v.cat limit 1),
       v.color, v.material, v.qty, v.unit, v.p1, v.p2::text[], nullif(v.note, '')
from (values
  ('VAI-01', 'Plateau rond transparent ajouré', 'Vaisselle, plateaux et emballages', 'Transparent', 'Acrylique', 2, 'pièce', '/catalogue/inventaire/vai-01-1.jpg', '{}', ''),
  ('VAI-02', 'Ramequin en terre cuite', 'Vaisselle, plateaux et emballages', 'Terracotta', 'Terre cuite', 21, 'pièce', '/catalogue/inventaire/vai-02-1.jpg', '{}', ''),
  ('VAI-03', 'Verre à pied rose ciselé', 'Vaisselle, plateaux et emballages', 'Rose', 'Verre', 10, 'pièce', '/catalogue/inventaire/vai-03-1.jpg', '{}', ''),
  ('VAI-04', 'Verre à pied transparent fleur de lys', 'Vaisselle, plateaux et emballages', 'Transparent', 'Verre', 2, 'pièce', '/catalogue/inventaire/vai-04-1.jpg', '{}', ''),
  ('VAI-05', 'Verre à pied vert anis fleur de lys', 'Vaisselle, plateaux et emballages', 'Vert anis', 'Verre', 3, 'pièce', '/catalogue/inventaire/vai-05-1.jpg', '{}', ''),
  ('VAI-06', 'Plat carré en verre martelé', 'Vaisselle, plateaux et emballages', 'Transparent', 'Verre', 7, 'pièce', '/catalogue/inventaire/vai-06-1.jpg', '{}', ''),
  ('VAI-07', 'Plat ovale blanc à perles', 'Vaisselle, plateaux et emballages', 'Blanc', 'Céramique', 11, 'pièce', '/catalogue/inventaire/vai-07-1.jpg', '{}', ''),
  ('VAI-08', 'Coupelle en verre festonnée liseré doré', 'Vaisselle, plateaux et emballages', 'Transparent, doré', 'Verre', 14, 'pièce', '/catalogue/inventaire/vai-08-1.jpg', '{}', ''),
  ('VAI-09', 'Plat rond en verre torsadé', 'Vaisselle, plateaux et emballages', 'Transparent', 'Verre', 12, 'pièce', '/catalogue/inventaire/vai-09-1.jpg', '{}', ''),
  ('VAI-10', 'Assiette blanche', 'Vaisselle, plateaux et emballages', 'Blanc', 'Porcelaine', 3, 'pièce', '/catalogue/inventaire/vai-10-1.jpg', '{/catalogue/inventaire/vai-10-2.jpg}', ''),
  ('VAI-11', 'Assiette « Los Angeles » rose', 'Vaisselle, plateaux et emballages', 'Rose', 'Mélamine', 4, 'pièce', '/catalogue/inventaire/vai-11-1.jpg', '{}', ''),
  ('VAI-12', 'Assiette à rayures roses (grand modèle)', 'Vaisselle, plateaux et emballages', 'Rose et crème', 'Céramique', 1, 'pièce', '/catalogue/inventaire/vai-12-1.jpg', '{}', 'Quantité à confirmer.'),
  ('VAI-13', 'Plateau rond en verre ciselé', 'Vaisselle, plateaux et emballages', 'Transparent', 'Verre', 7, 'pièce', '/catalogue/inventaire/vai-13-1.jpg', '{}', ''),
  ('VAI-14', 'Assiette crème', 'Vaisselle, plateaux et emballages', 'Crème', 'Céramique', 8, 'pièce', '/catalogue/inventaire/vai-14-1.jpg', '{}', ''),
  ('VAI-15', 'Tasse et soucoupe en verre', 'Vaisselle, plateaux et emballages', 'Transparent', 'Verre', 9, 'ensemble', '/catalogue/inventaire/vai-15-1.jpg', '{}', ''),
  ('EMB-01', 'Gobelets « 70 & Fabulous »', 'Vaisselle, plateaux et emballages', 'Transparent', 'Plastique', 10, 'pièce', '/catalogue/inventaire/emb-01-1.jpg', '{}', ''),
  ('EMB-02', 'Fourchettes en bois', 'Vaisselle, plateaux et emballages', 'Bois', 'Bois', 50, 'pièce', '/catalogue/inventaire/emb-02-1.jpg', '{}', ''),
  ('EMB-03', 'Barquettes kraft', 'Vaisselle, plateaux et emballages', 'Kraft', 'Carton', 34, 'pièce', '/catalogue/inventaire/emb-03-1.jpg', '{/catalogue/inventaire/emb-03-2.jpg}', 'Deux modèles en photo (à 2 cases et carrée) : vérifier le nombre de chaque.'),
  ('EMB-04', 'Gobelets kraft', 'Vaisselle, plateaux et emballages', 'Kraft', 'Carton', 25, 'pièce', '/catalogue/inventaire/emb-04-1.jpg', '{}', ''),
  ('EMB-05', 'Gobelets blancs', 'Vaisselle, plateaux et emballages', 'Blanc', 'Carton', 32, 'pièce', '/catalogue/inventaire/emb-05-1.jpg', '{}', ''),
  ('EMB-06', 'Gobelets blancs (lot de 20)', 'Vaisselle, plateaux et emballages', 'Blanc', 'Carton', 20, 'pièce', '/catalogue/inventaire/emb-06-1.jpg', '{}', ''),
  ('EMB-07', 'Gobelets motif café', 'Vaisselle, plateaux et emballages', 'Crème et noir', 'Carton', 50, 'pièce', '/catalogue/inventaire/emb-07-1.jpg', '{}', ''),
  ('EMB-08', 'Gobelets Maroc 2025', 'Vaisselle, plateaux et emballages', 'Rouge et vert', 'Carton', 36, 'pièce', '/catalogue/inventaire/emb-08-1.jpg', '{}', ''),
  ('EMB-09', 'Gobelets noirs et rouges', 'Vaisselle, plateaux et emballages', 'Noir et rouge', 'Carton', 5, 'pièce', '/catalogue/inventaire/emb-09-1.jpg', '{}', ''),
  ('EMB-10', 'Emballages kraft trapézoïdaux', 'Vaisselle, plateaux et emballages', 'Kraft', 'Carton', 20, 'pièce', '/catalogue/inventaire/emb-10-1.jpg', '{}', ''),
  ('VAS-11', 'Bouteille en verre losanges', 'Décoration', 'Transparent', 'Verre', 2, 'pièce', '/catalogue/inventaire/vas-11-1.jpg', '{}', ''),
  ('VAS-12', 'Carafe en verre', 'Décoration', 'Transparent', 'Verre', 26, 'pièce', '/catalogue/inventaire/vas-12-1.jpg', '{}', ''),
  ('VAS-13', 'Vase en terre cuite', 'Décoration', 'Terracotta', 'Terre cuite', 1, 'pièce', '/catalogue/inventaire/vas-13-1.jpg', '{}', ''),
  ('NEO-13', 'Néon A&B', 'Décoration', 'Blanc', 'Néon LED', 1, 'pièce', '/catalogue/inventaire/neo-13-1.jpg', '{}', 'Quantité à confirmer.'),
  ('NEO-14', 'Néon initiales calligraphiées', 'Décoration', 'Blanc', 'Néon LED', 1, 'pièce', '/catalogue/inventaire/neo-14-1.jpg', '{}', 'Quantité à confirmer.'),
  ('NEO-15', 'Néon C&H', 'Décoration', 'Blanc chaud', 'Néon LED', 1, 'pièce', '/catalogue/inventaire/neo-15-1.jpg', '{}', 'Quantité à confirmer.'),
  ('DEC-16', 'Champignons décoratifs', 'Décoration', 'Rouge et blanc', null, 10, 'pièce', '/catalogue/inventaire/dec-16-1.jpg', '{}', ''),
  ('DEC-17', 'Lanterne nude', 'Décoration', 'Nude', 'Métal', 2, 'pièce', '/catalogue/inventaire/dec-17-1.jpg', '{}', ''),
  ('DEC-18', 'Rouleaux dorés', 'Décoration', 'Doré', null, 2, 'pièce', '/catalogue/inventaire/dec-18-1.jpg', '{}', ''),
  ('DEC-19', 'Tarbouche bleu marine', 'Décoration', 'Bleu marine', 'Feutre', 6, 'pièce', '/catalogue/inventaire/dec-19-1.jpg', '{}', ''),
  ('LUM-02', 'Guirlande guinguette', 'Lumières', 'Noir, ampoules blanches', null, 1, 'pièce', '/catalogue/inventaire/lum-02-1.jpg', '{}', 'Quantité à confirmer.'),
  ('LUM-03', 'Projecteur LED 50 W', 'Lumières', 'Noir', null, 1, 'pièce', '/catalogue/inventaire/lum-03-1.jpg', '{}', 'Quantité à confirmer.'),
  ('STD-01', 'Stand barbe à papa « Circus »', 'Stands', 'Rouge', null, 1, 'pièce', '/catalogue/inventaire/std-01-1.jpg', '{}', ''),
  ('FIG-01', 'Oie au ruban vert', 'Figurines polypro', 'Blanc, ruban vert', 'Polystyrène', 1, 'pièce', '/catalogue/inventaire/fig-01-1.jpg', '{}', ''),
  ('FIG-02', 'Oie au ruban rose', 'Figurines polypro', 'Blanc, ruban rose', 'Polystyrène', 1, 'pièce', '/catalogue/inventaire/fig-02-1.jpg', '{}', ''),
  ('FIG-03', 'Petite oie au ruban ivoire', 'Figurines polypro', 'Blanc, ruban ivoire', 'Polystyrène', 2, 'pièce', '/catalogue/inventaire/fig-03-1.jpg', '{}', ''),
  ('FIG-04', 'Grande oie au ruban ivoire', 'Figurines polypro', 'Blanc, ruban ivoire', 'Polystyrène', 2, 'pièce', '/catalogue/inventaire/fig-04-1.jpg', '{}', ''),
  ('FIG-05', 'Lapin au ruban rose', 'Figurines polypro', 'Blanc, ruban rose', 'Polystyrène', 9, 'pièce', '/catalogue/inventaire/fig-05-1.jpg', '{}', ''),
  ('GON-01', 'Gonfleur électrique bleu', 'Ballons et gonfleurs', 'Bleu', null, 1, 'pièce', '/catalogue/inventaire/gon-01-1.jpg', '{}', ''),
  ('GON-02', 'Gonfleur électrique rose et bleu', 'Ballons et gonfleurs', 'Rose et bleu', null, 5, 'pièce', '/catalogue/inventaire/gon-02-1.jpg', '{}', ''),
  ('GON-03', 'Gonfleur électrique orange', 'Ballons et gonfleurs', 'Orange', null, 1, 'pièce', '/catalogue/inventaire/gon-03-1.jpg', '{}', 'Quantité à confirmer.'),
  ('BAL-01', 'Ballons bleu ciel · pot', 'Ballons et gonfleurs', 'Bleu ciel', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-01-1.jpg', '{}', ''),
  ('BAL-02', 'Ballons bleu ciel clair · pot', 'Ballons et gonfleurs', 'Bleu ciel clair', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-02-1.jpg', '{}', ''),
  ('BAL-03', 'Ballons rouge · pot', 'Ballons et gonfleurs', 'Rouge', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-03-1.jpg', '{}', ''),
  ('BAL-04', 'Ballons bleu', 'Ballons et gonfleurs', 'Bleu', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-04-1.jpg', '{}', ''),
  ('BAL-05', 'Ballons noir · pot', 'Ballons et gonfleurs', 'Noir', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-05-1.jpg', '{}', ''),
  ('BAL-06', 'Ballons lavande · sachet', 'Ballons et gonfleurs', 'Lavande', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-06-1.jpg', '{}', ''),
  ('BAL-07', 'Ballons argenté · sachet', 'Ballons et gonfleurs', 'Argenté', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-07-1.jpg', '{}', ''),
  ('BAL-08', 'Ballons noir · sachet', 'Ballons et gonfleurs', 'Noir', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-08-1.jpg', '{}', ''),
  ('BAL-09', 'Ballons saumon · sachet', 'Ballons et gonfleurs', 'Saumon', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-09-1.jpg', '{}', ''),
  ('BAL-10', 'Ballons mauve · pot', 'Ballons et gonfleurs', 'Mauve', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-10-1.jpg', '{}', ''),
  ('BAL-11', 'Ballons pêche · pot', 'Ballons et gonfleurs', 'Pêche', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-11-1.jpg', '{}', ''),
  ('BAL-12', 'Ballons ivoire · pot', 'Ballons et gonfleurs', 'Ivoire', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-12-1.jpg', '{}', ''),
  ('BAL-13', 'Ballons beige · pot', 'Ballons et gonfleurs', 'Beige', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-13-1.jpg', '{}', ''),
  ('BAL-14', 'Ballons taupe foncé · pot', 'Ballons et gonfleurs', 'Taupe foncé', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-14-1.jpg', '{}', ''),
  ('BAL-15', 'Ballons fuchsia · pot', 'Ballons et gonfleurs', 'Fuchsia', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-15-1.jpg', '{}', ''),
  ('BAL-16', 'Ballons caramel clair · pot', 'Ballons et gonfleurs', 'Caramel clair', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-16-1.jpg', '{}', ''),
  ('BAL-17', 'Ballons crème · pot', 'Ballons et gonfleurs', 'Crème', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-17-1.jpg', '{}', ''),
  ('BAL-18', 'Ballons bleu gris · sachet', 'Ballons et gonfleurs', 'Bleu gris', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-18-1.jpg', '{}', ''),
  ('BAL-19', 'Ballons beige (Tongxuan) · sachet', 'Ballons et gonfleurs', 'Beige (Tongxuan)', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-19-1.jpg', '{}', ''),
  ('BAL-20', 'Ballons bleu ciel (Tong Chao) · sachet', 'Ballons et gonfleurs', 'Bleu ciel (Tong Chao)', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-20-1.jpg', '{}', ''),
  ('BAL-21', 'Ballons terracotta rosé · sachet', 'Ballons et gonfleurs', 'Terracotta rosé', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-21-1.jpg', '{}', ''),
  ('BAL-22', 'Ballons jaune · sachet', 'Ballons et gonfleurs', 'Jaune', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-22-1.jpg', '{}', ''),
  ('BAL-23', 'Ballons bleu moyen · sachet', 'Ballons et gonfleurs', 'Bleu moyen', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-23-1.jpg', '{}', ''),
  ('BAL-24', 'Ballons taupe rosé · sachet', 'Ballons et gonfleurs', 'Taupe rosé', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-24-1.jpg', '{}', ''),
  ('BAL-25', 'Ballons grège (arabesques) · sachet', 'Ballons et gonfleurs', 'Grège (arabesques)', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-25-1.jpg', '{}', ''),
  ('BAL-26', 'Ballons rouge · sachet', 'Ballons et gonfleurs', 'Rouge', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-26-1.jpg', '{}', ''),
  ('BAL-27', 'Ballons beige crème · sachet', 'Ballons et gonfleurs', 'Beige crème', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-27-1.jpg', '{}', ''),
  ('BAL-28', 'Ballons grège (Tong Chao) · sachet', 'Ballons et gonfleurs', 'Grège (Tong Chao)', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-28-1.jpg', '{}', ''),
  ('BAL-29', 'Ballons blanc · sachet', 'Ballons et gonfleurs', 'Blanc', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-29-1.jpg', '{}', ''),
  ('BAL-30', 'Ballons vert pomme · sachet', 'Ballons et gonfleurs', 'Vert pomme', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-30-1.jpg', '{}', ''),
  ('BAL-31', 'Ballons rose vif · sachet', 'Ballons et gonfleurs', 'Rose vif', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-31-1.jpg', '{}', ''),
  ('BAL-32', 'Ballons grège · sachet', 'Ballons et gonfleurs', 'Grège', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-32-1.jpg', '{}', ''),
  ('BAL-33', 'Ballons orange · sachet', 'Ballons et gonfleurs', 'Orange', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-33-1.jpg', '{}', ''),
  ('BAL-34', 'Ballons grège · pot', 'Ballons et gonfleurs', 'Grège', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-34-1.jpg', '{}', ''),
  ('BAL-35', 'Ballons turquoise · pot', 'Ballons et gonfleurs', 'Turquoise', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-35-1.jpg', '{}', ''),
  ('BAL-36', 'Ballons bordeaux · pot', 'Ballons et gonfleurs', 'Bordeaux', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-36-1.jpg', '{}', ''),
  ('BAL-37', 'Ballons corail · pot', 'Ballons et gonfleurs', 'Corail', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-37-1.jpg', '{}', ''),
  ('BAL-38', 'Ballons marron · pot', 'Ballons et gonfleurs', 'Marron', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-38-1.jpg', '{}', ''),
  ('BAL-39', 'Ballons vert foncé · pot', 'Ballons et gonfleurs', 'Vert foncé', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-39-1.jpg', '{}', ''),
  ('BAL-40', 'Ballons noir', 'Ballons et gonfleurs', 'Noir', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-40-1.jpg', '{}', ''),
  ('BAL-41', 'Ballons à modeler multicolores · sachet', 'Ballons et gonfleurs', 'Multicolore', 'Latex', 1, 'sachet', '/catalogue/inventaire/bal-41-1.jpg', '{}', ''),
  ('BAL-42', 'Ballons à modeler multicolores · pot', 'Ballons et gonfleurs', 'Multicolore', 'Latex', 1, 'pot', '/catalogue/inventaire/bal-42-1.jpg', '{}', '')
) as v(code, name, cat, color, material, qty, unit, p1, p2, note)
where not exists (select 1 from public.stock_items s where upper(s.code) = upper(v.code));

do $$ declare n int; begin
  select count(*) into n from public.stock_items where photo_path like '/catalogue/inventaire/%';
  raise notice 'Articles de l''inventaire du 7 déc présents : % sur 88', n;
end $$;
