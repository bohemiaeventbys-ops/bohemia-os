-- 9 déc (photo de la propriétaire) : étagère échelle blanche 4 plateaux, rangée avec les chevalets (Décoration).
insert into public.stock_items (code, name, category_id, color, material, dimensions, qty_good, unit, photo_path, photo_paths, notes)
select 'DEC-20', 'Étagère échelle blanche (4 plateaux)',
       (select id from public.stock_categories c where c.name = 'Décoration' limit 1),
       'Blanc', 'Bois', null, 1, 'pièce', '/catalogue/materiel/dec-20-1.jpg', '{}'::text[], 'Présentoir pour boîtes, bonbons, cadeaux'
where not exists (select 1 from public.stock_items s where upper(s.code) = 'DEC-20');
