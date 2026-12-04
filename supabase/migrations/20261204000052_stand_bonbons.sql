-- Stand bonbons (4 déc) : 2200 DH jusqu'à 20 personnes, puis un prix par personne en plus (réglable dans la liste des activités).
insert into public.activity_catalog (code, category, name, emoji, price, per_person, sort_order)
values ('bonbons', 'stand', 'Stand bonbons', '🍬', 2200, 500, 265)
on conflict (code) do nothing;

-- Ajouté à l'anniversaire de Céliane / Selyan (à venir) pour 20 enfants
do $$
declare n int; names text; o uuid;
begin
  with ev as (
    select id, name from public.events
    where event_date >= (now() at time zone 'Africa/Casablanca')::date
      and (name ~* '[cs][eé]l[iy]a?n' or coalesce(child_name, '') ~* '[cs][eé]l[iy]a?n')
  ), ins as (
    insert into public.event_activities (event_id, code, qty, note)
    select id, 'bonbons', 20, '20 enfants' from ev
    on conflict (event_id, code) do nothing
    returning event_id
  )
  select count(*), string_agg(ev.name, ', ') into n, names from ins join ev on ev.id = ins.event_id;
  for o in select employee_id from public.finance_owner loop
    perform public.notify(o, 'stand', 'Stand bonbons',
      case when n > 0 then 'Ajouté pour 20 enfants à : ' || names || '.'
           else 'Anniversaire de Céliane introuvable : ajoutez le stand bonbons depuis l''événement (Activités & stands).' end,
      '/evenements', 'stand-bonbons-4dec');
  end loop;
end $$;
