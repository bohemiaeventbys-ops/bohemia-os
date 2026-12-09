-- Table en S blanche : 4 demi-tables, 2 demi-tables = 1 table en S → 2 tables (catégorie Tables & mobilier).
insert into public.stock_items (code, name, category_id, color, material, qty_good, unit, photo_path, photo_paths, notes)
select 'TAB-33', 'Table en S blanche (2 demi-tables)',
  (select id from public.stock_categories where name = 'Tables & mobilier' limit 1),
  'Blanc', 'Bois laqué', 2, 'table', '/catalogue/materiel/tab-33-1.jpg', '{/catalogue/materiel/tab-33-2.jpg}',
  '4 demi-tables en tout : 2 demi-tables forment 1 table en S.'
where not exists (select 1 from public.stock_items where upper(code) = 'TAB-33');
