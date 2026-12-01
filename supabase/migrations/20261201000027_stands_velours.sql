-- 27 · Stock : 5 stands (crêpes, gaufres, poke bowl, pop-corn, crêpes & fontaine chocolat) + banc et tabouret velours rouge.
-- Mesures inconnues : « à mesurer » (page « Mesures à prendre »). Sans doublon si collé deux fois.
alter table public.stock_items add column if not exists photo_paths text[] not null default '{}';
insert into public.stock_categories (name, icon, color, sort_order)
select v.name, v.icon, v.color, v.sort_order from (values ('Salons & chaises', 'table', 'sand', 25), ('Stands', 'frame', 'rose', 27)) as v(name, icon, color, sort_order)
where not exists (select 1 from public.stock_categories c where c.name = v.name);

insert into public.stock_items (code, name, category_id, color, material, dimensions, photo_path, photo_paths, qty_good, unit)
select v.code, v.name, (select id from public.stock_categories c where c.name = v.cat),
       v.color, v.material, 'à mesurer', v.photo_path, '{}'::text[], 1, 'pièce'
from (values
  ('STA-04', 'Stand Crêpes Bar', 'Stands', 'Blanc, auvent festonné', 'Bois', '/catalogue/materiel/sta-04-1.jpg'),
  ('STA-05', 'Stand Gaufres Bar', 'Stands', 'Blanc, auvent festonné', 'Bois', '/catalogue/materiel/sta-05-1.jpg'),
  ('STA-06', 'Stand Poke Bowl Bar', 'Stands', 'Blanc, auvent rayé beige', 'Bois', '/catalogue/materiel/sta-06-1.jpg'),
  ('STA-07', 'Stand Pop-Corn (bois cannelé)', 'Stands', 'Blanc et bois cannelé', 'Bois', '/catalogue/materiel/sta-07-1.jpg'),
  ('STA-08', 'Stand Crêpes & fontaine chocolat (bois cannelé)', 'Stands', 'Blanc et bois cannelé', 'Bois', '/catalogue/materiel/sta-08-1.jpg'),
  ('SAL-11', 'Banc velours rouge à franges', 'Salons & chaises', 'Rouge', 'Velours, pieds bois', '/catalogue/materiel/sal-11-1.jpg'),
  ('SAL-12', 'Tabouret velours rouge à franges', 'Salons & chaises', 'Rouge bordeaux', 'Velours, pied bois', '/catalogue/materiel/sal-12-1.jpg')
) as v(code, name, cat, color, material, photo_path)
where not exists (select 1 from public.stock_items s where upper(s.code) = upper(v.code));

select count(*) as ajoutes from public.stock_items where code in ('STA-04','STA-05','STA-06','STA-07','STA-08','SAL-11','SAL-12');
