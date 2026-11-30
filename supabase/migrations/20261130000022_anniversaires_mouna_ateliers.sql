-- =====================================================================
-- BOHEMIA OS : anniversaires « formule » ou « sur mesure », catalogue de Mouna, ateliers créatifs
-- - events.formula_id / kids : l'anniversaire formule (gâteau + déco) et le nombre d'enfants
-- - formula_packs() : les formules et ce qu'elles contiennent, SANS les prix (pour toute l'équipe)
-- - Mouna : toute l'animation + les gonflables deviennent ses articles (prix de vente repris des formules)
-- - « Bohemia — Ateliers créatifs » : les ateliers, prix par enfant
-- Nécessite les mises à jour « formules » et « prix prestataires ». Rejouable sans risque.
-- =====================================================================

alter table public.events add column if not exists formula_id uuid references public.formulas (id) on delete set null;
alter table public.events add column if not exists kids int check (kids is null or kids > 0);
alter table public.supplier_products add column if not exists formula_code text;

create or replace function public.formula_packs()
returns table (id uuid, code text, name text, description text, included jsonb, made_by text)
language sql stable security definer set search_path = public as $$
  select f.id, f.code, f.name, f.description, f.included, f.made_by from public.formulas f
  where f.category = 'Formules anniversaire' and f.is_active and f.pricing->>'mode' = 'paliers'
  order by f.sort_order, f.name
$$;
revoke execute on function public.formula_packs() from public, anon;
grant execute on function public.formula_packs() to authenticated;

do $$
declare sid uuid; pid uuid; f record; unit text; price numeric;
begin
  -- Mouna : animation + gonflables
  select id into sid from public.suppliers where name ilike 'mouna%' order by created_at limit 1;
  if sid is null then
    insert into public.suppliers (name, kind, categories, notes) values ('Mouna — Animation', 'prestataire', '{Animation,Gonflables}', 'Animation et gonflables.') returning id into sid;
  end if;
  update public.suppliers set categories = (select array(select distinct unnest(categories || '{Animation,Gonflables}'::text[]))) where id = sid;
  for f in select * from public.formulas where category in ('Animation', 'Gonflables et jeux') order by sort_order loop
    select id into pid from public.supplier_products where supplier_id = sid and (formula_code = f.code or lower(name) = lower(f.name)) limit 1;
    if pid is null then
      insert into public.supplier_products (supplier_id, category, name, unit, sort_order, description, formula_code)
      values (sid, case when f.category = 'Animation' then 'Animation' else 'Gonflables' end, f.name, 'forfait', f.sort_order, f.description, f.code)
      returning id into pid;
      insert into public.supplier_product_prices (product_id, cost_mad, price_mad, price_mode)
      values (pid, null, nullif(f.pricing->>'price', '')::numeric, 'fixe') on conflict (product_id) do nothing;
    end if;
  end loop;

  -- Ateliers créatifs (faits par Bohemia)
  select id into sid from public.suppliers where name ilike 'bohemia%atelier%' limit 1;
  if sid is null then
    insert into public.suppliers (name, kind, categories, notes)
    values ('Bohemia — Ateliers créatifs', 'prestataire', '{"Ateliers créatifs"}', 'Ateliers faits par Bohemia. 1 animatrice pour 10 enfants.') returning id into sid;
  end if;
  for f in select * from public.formulas where category = 'Ateliers créatifs' order by sort_order loop
    select id into pid from public.supplier_products where supplier_id = sid and (formula_code = f.code or lower(name) = lower(f.name)) limit 1;
    if pid is null then
      unit := case when f.pricing->>'mode' = 'par_enfant' then 'enfant' else 'forfait' end;
      price := nullif(f.pricing->>'price', '')::numeric;
      insert into public.supplier_products (supplier_id, category, name, unit, sort_order, description, formula_code)
      values (sid, 'Ateliers créatifs', f.name, unit, f.sort_order, f.description, f.code) returning id into pid;
      insert into public.supplier_product_prices (product_id, cost_mad, price_mad, price_mode)
      values (pid, null, price, 'fixe') on conflict (product_id) do nothing;
    end if;
  end loop;
end $$;
