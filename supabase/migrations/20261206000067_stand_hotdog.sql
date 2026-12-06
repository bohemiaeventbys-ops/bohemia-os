-- Stand hot dog (Mehdi Shawarma) : 3400 DH jusqu'à 20 personnes, puis 170 DH par personne (3400 / 20).
insert into public.activity_catalog (code, category, name, emoji, price, per_person, sort_order, made_by)
values ('hotdog', 'stand', 'Stand hot dog', '🌭', 3400, 170, 325, 'Mehdi')
on conflict (code) do update set price = 3400, per_person = 170, made_by = 'Mehdi';

insert into public.formulas (code, category, name, description, included, pricing, made_by, sort_order)
values ('bb-hotdog', 'Stands', 'Stand hot dog', 'Prix pour 20 personnes minimum, puis supplément par personne. 1 portion par personne.',
  '[]'::jsonb, '{"mode": "stand", "base": 3400, "min": 20, "per_pers": 170}'::jsonb, 'Mehdi', 134)
on conflict (code) do nothing;
update public.formulas f set supplier_id = s.id from public.suppliers s
where f.code = 'bb-hotdog' and f.supplier_id is null and s.is_active and s.name ilike 'Mehdi%';
