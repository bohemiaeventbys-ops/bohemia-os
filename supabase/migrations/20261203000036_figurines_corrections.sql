-- BOHEMIA OS : corrections du tri des figurines (3 déc, demandées par la propriétaire)
-- - Dior bleu = Dior : un seul thème « Dior »
-- - Cars = Hot Wheels : un seul thème « Hot Wheels »
-- - Lapin : on retire les photos importées le 3 déc (elles sont renvoyées triées : Lapin / Canard / Princesse)
do $$
declare d uuid; db uuid; hw uuid; ca uuid; la uuid;
begin
  select id into d  from public.figurine_themes where kind = 'theme' and lower(trim(name)) = 'dior';
  select id into db from public.figurine_themes where kind = 'theme' and lower(trim(name)) = 'dior bleu';
  if db is not null then
    if d is null then update public.figurine_themes set name = 'Dior' where id = db;
    else update public.figurine_photos set theme_id = d where theme_id = db; delete from public.figurine_themes where id = db; end if;
  end if;
  select id into hw from public.figurine_themes where kind = 'theme' and lower(trim(name)) = 'hot wheels';
  select id into ca from public.figurine_themes where kind = 'theme' and lower(trim(name)) = 'cars (flash mcqueen)';
  if ca is not null then
    if hw is null then update public.figurine_themes set name = 'Hot Wheels' where id = ca;
    else update public.figurine_photos set theme_id = hw where theme_id = ca; delete from public.figurine_themes where id = ca; end if;
  end if;
  select id into la from public.figurine_themes where kind = 'theme' and lower(trim(name)) = 'lapin';
  if la is not null then
    delete from public.figurine_photos
    where theme_id = la and path like '%/import-%' and created_at >= '2026-12-03 15:00+00' and created_at < '2026-12-03 15:30+00';
  end if;
end $$;
