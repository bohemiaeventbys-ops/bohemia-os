-- Stand fontaine chocolat (7 déc) : brochettes de fruits et marshmallow, 1 500 DH pour 20 pers.
-- puis 75 DH par personne en plus. Fait par Bohemia. Rejouable sans risque.
insert into public.activity_catalog (code, category, name, emoji, price, per_person, flat, from_price, sort_order, made_by) values
  ('fontaine', 'stand', 'Stand fontaine chocolat (brochettes fruits et marshmallow)', '🍫', 1500, 75, false, false, 375, 'Bohemia')
on conflict (code) do nothing;

insert into public.formulas (code, category, name, description, included, pricing, made_by, sort_order) values
  ('bb-fontaine', 'Stands', 'Stand fontaine chocolat (brochettes fruits et marshmallow)', 'Prix pour 20 personnes minimum, puis supplément par personne. 1 portion par personne.', '[]'::jsonb, '{"mode": "stand", "base": 1500, "min": 20, "per_pers": 75}'::jsonb, 'Bohemia', 138)
on conflict (code) do nothing;
