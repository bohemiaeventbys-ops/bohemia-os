-- Qui fait chaque stand (6 déc) : Mouna = crêpes, gaufres, barbe à papa, pop-corn ;
-- Mehdi Shawarma = burger, chawarma, grillade, hot dog ; Mondolina = glace ; bonbons et le reste des stands = Bohemia.
alter table public.activity_catalog add column if not exists made_by text;
update public.activity_catalog set made_by = case
  when code in ('crepe', 'gaufre', 'barbe', 'popcorn') then 'Mouna'
  when code in ('burger', 'chawarma', 'grill', 'hotdog') then 'Mehdi'
  when code = 'glace' then 'Mondolina'
  when category in ('animation', 'gonflable') then 'Mouna'
  else 'Bohemia' end;

update public.formulas set made_by = case
  when code in ('bb-crepe', 'bb-gaufre', 'bb-barbe', 'bb-popcorn') then 'Mouna'
  when code in ('bb-burger', 'bb-chawarma', 'bb-grill', 'bb-hotdog') then 'Mehdi'
  when code = 'bb-glace' then 'Mondolina'
  else 'Bohemia' end,
  supplier_id = null
where category = 'Stands';
update public.formulas f set supplier_id = s.id
from public.suppliers s
where f.category = 'Stands' and f.made_by <> 'Bohemia' and s.is_active and s.name ilike f.made_by || '%';
