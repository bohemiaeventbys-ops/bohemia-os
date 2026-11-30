-- =====================================================================
-- BOHEMIA OS : 3 sortes de prix pour les articles des prestataires
--   fixe      : un prix par pièce (cupcake 10 DH → vendu 25 DH)
--   degressif : prix qui baisse au-delà d'une quantité (cake : 55 DH la part, 50 DH au-delà de 20 parts)
--   sur_devis : pas de prix fixe, on le tape à chaque commande (pièce montée)
-- + le catalogue de Romaïsa (cake design). Rejouable sans risque : ne remplace jamais un prix déjà saisi.
-- =====================================================================

alter table public.supplier_products add column if not exists description text;

alter table public.supplier_product_prices add column if not exists price_mode text not null default 'fixe';
alter table public.supplier_product_prices add column if not exists tier_from numeric(10, 2);
alter table public.supplier_product_prices add column if not exists tier_cost numeric(12, 2);
alter table public.supplier_product_prices add column if not exists tier_price numeric(12, 2);
do $$ begin
  alter table public.supplier_product_prices add constraint spp_mode_chk check (price_mode in ('fixe', 'degressif', 'sur_devis'));
exception when duplicate_object then null; end $$;

-- Prix unitaires d'un article pour une quantité donnée
create or replace function public.product_unit_prices(p_product uuid, p_qty numeric)
returns table (unit_cost numeric, unit_price numeric)
language sql stable security definer set search_path = public as $$
  select
    case when p.price_mode = 'sur_devis' then null
         when p.price_mode = 'degressif' and p.tier_from is not null and p_qty > p.tier_from then coalesce(p.tier_cost, p.cost_mad)
         else p.cost_mad end,
    case when p.price_mode = 'sur_devis' then null
         when p.price_mode = 'degressif' and p.tier_from is not null and p_qty > p.tier_from then coalesce(p.tier_price, p.price_mad)
         else p.price_mad end
  from public.supplier_product_prices p where p.product_id = p_product
$$;
revoke execute on function public.product_unit_prices(uuid, numeric) from public, anon, authenticated;

-- Prix figés à l'ajout ; recalculés si la quantité change (sauf prix libre déjà tapé)
create or replace function public.esl_copy_prices()
returns trigger language plpgsql security definer set search_path = public as $$
declare m text;
begin
  if new.product_id is null then return new; end if;
  select price_mode into m from public.supplier_product_prices where product_id = new.product_id;
  if tg_op = 'INSERT' then
    insert into public.event_service_line_prices (line_id, event_id, unit_cost, unit_price)
    select new.id, new.event_id, x.unit_cost, x.unit_price from public.product_unit_prices(new.product_id, new.qty) x
    on conflict (line_id) do nothing;
  elsif new.qty is distinct from old.qty and coalesce(m, 'fixe') = 'degressif' then
    update public.event_service_line_prices l set unit_cost = x.unit_cost, unit_price = x.unit_price
    from public.product_unit_prices(new.product_id, new.qty) x where l.line_id = new.id;
  end if;
  return new;
end $$;
revoke execute on function public.esl_copy_prices() from public, anon;
drop trigger if exists t_esl_prices on public.event_service_lines;
create trigger t_esl_prices after insert or update of qty on public.event_service_lines for each row execute function public.esl_copy_prices();

-- ---------------------------------------------------------------------
-- Catalogue Romaïsa (cake design) — prix HT
-- ---------------------------------------------------------------------
do $$
declare sid uuid; pid uuid; r record;
begin
  select id into sid from public.suppliers where name ilike 'roma%' order by created_at limit 1;
  if sid is null then
    insert into public.suppliers (name, kind, categories, notes)
    values ('Romaïsa — Cake design', 'prestataire', '{"Cake design"}', 'Gâteaux, mignardises, pyramides.') returning id into sid;
  end if;

  for r in select * from (values
    (1,  'Gâteau cake design (à la part)', 'part', 'fixe'::text, 55::numeric, 95::numeric, 20::numeric, 50::numeric, 95::numeric,
         '10 parts : 1 niveau · 15 parts : 1 niveau, plus haut · 20 parts : 2 niveaux · 30 parts : 2 niveaux, plus haut. Au-delà de 20 parts : 50 DH la part.'),
    (2,  'Pièce montée (plus de 30 parts)', 'pièce', 'sur_devis', null, null, null, null, null, 'Prix décidé avec Romaïsa à chaque fois (40 parts : 3 niveaux…).'),
    (10, 'Cupcake', 'pièce', 'fixe', 10, 25, null, null, null, null),
    (11, 'Sablé', 'pièce', 'fixe', 10, 25, null, null, null, null),
    (12, 'Magnum', 'pièce', 'fixe', 10, 25, null, null, null, null),
    (13, 'Donut', 'pièce', 'fixe', 10, 25, null, null, null, null),
    (14, 'Mini donut', 'pièce', 'fixe', 10, 25, null, null, null, null),
    (15, 'Verrine', 'pièce', 'fixe', 12, 25, null, null, null, null),
    (20, 'Pyramide macaron — petite', 'pièce', 'fixe', 200, 650, null, null, null, null),
    (21, 'Pyramide macaron — moyenne', 'pièce', 'fixe', 250, 850, null, null, null, null),
    (22, 'Pyramide macaron — grande', 'pièce', 'fixe', 350, 950, null, null, null, null),
    (23, 'Pyramide madeleine — petite', 'pièce', 'fixe', 200, 650, null, null, null, null),
    (24, 'Pyramide madeleine — moyenne', 'pièce', 'fixe', 250, 850, null, null, null, null),
    (25, 'Pyramide madeleine — grande', 'pièce', 'fixe', 350, 950, null, null, null, null),
    (26, 'Pyramide chou caramélisé — petite', 'pièce', 'fixe', 200, 650, null, null, null, null),
    (27, 'Pyramide chou caramélisé — moyenne', 'pièce', 'fixe', 250, 850, null, null, null, null),
    (28, 'Pyramide chou caramélisé — grande', 'pièce', 'fixe', 350, 950, null, null, null, null),
    (29, 'Pyramide corne de gazelle enrobée chocolat — petite', 'pièce', 'fixe', 200, 650, null, null, null, null),
    (30, 'Pyramide corne de gazelle enrobée chocolat — moyenne', 'pièce', 'fixe', 250, 850, null, null, null, null),
    (31, 'Pyramide corne de gazelle enrobée chocolat — grande', 'pièce', 'fixe', 350, 950, null, null, null, null)
  ) as v(ord, name, unit, mode, cost, price, tfrom, tcost, tprice, descr) loop
    select id into pid from public.supplier_products where supplier_id = sid and lower(name) = lower(r.name) limit 1;
    if pid is null then
      insert into public.supplier_products (supplier_id, category, name, unit, sort_order, description)
      values (sid, 'Cake design', r.name, r.unit, r.ord, r.descr) returning id into pid;
    end if;
    insert into public.supplier_product_prices (product_id, cost_mad, price_mad, price_mode, tier_from, tier_cost, tier_price)
    values (pid, r.cost, r.price, case when r.ord = 1 then 'degressif' else r.mode end, r.tfrom, r.tcost, r.tprice)
    on conflict (product_id) do nothing;
  end loop;
end $$;
