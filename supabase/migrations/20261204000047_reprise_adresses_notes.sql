-- Reprise plus large des adresses écrites par Rita dans les notes des fiches (4 déc).
-- Ligne par ligne : une ligne qui parle de « notification » → adresse de notification ;
-- une ligne qui parle d'adresse / habitation / domicile → adresse d'habitation.
-- Si la ligne ne contient que le titre, on prend la ligne suivante. On ne remplit que les champs vides, les notes restent.
create or replace function pg_temp.addr_value(p_line text, p_next text) returns text language sql immutable as $$
  select nullif(trim(both ' :-–—.' from coalesce(
    nullif(trim(both ' :-–—.' from regexp_replace(p_line,
      '^\s*[-•*]?\s*(adresse|adr\.?|address)?\s*(de|d''|d’)?\s*(la\s+)?(notification|notif\.?|habitation|domicile|actuelle|personnelle|perso)?\s*[:\-–—]?\s*', '', 'i')), ''),
    p_next)), '')
$$;

do $$
declare r record; l text[]; i int; v_notif text; v_home text; n int := 0; v_to uuid; ln text; nx text;
begin
  for r in select e.id, e.notes, p.address, p.notification_address
           from public.employees e left join public.employee_private p on p.employee_id = e.id
           where coalesce(e.notes, '') ~* '(adress|adr\.|habitation|domicile|notif)' loop
    l := regexp_split_to_array(r.notes, '\r?\n');
    v_notif := null; v_home := null;
    for i in 1 .. coalesce(array_length(l, 1), 0) loop
      ln := l[i]; nx := case when i < array_length(l, 1) then nullif(trim(l[i + 1]), '') end;
      if ln ~* 'notif' and v_notif is null then
        v_notif := pg_temp.addr_value(ln, nx);
      elsif ln ~* '(adress|adr\.|habitation|domicile)' and v_home is null then
        v_home := pg_temp.addr_value(ln, nx);
      end if;
    end loop;
    if v_notif ~* '^(idem|m[eê]me|pareil)' then v_notif := v_home; end if;
    -- Une seule ligne avec les deux (« Adresse : … ») sans précision : c'est l'adresse d'habitation
    if (v_notif is not null and r.notification_address is null) or (v_home is not null and r.address is null) then
      insert into public.employee_private (employee_id, notification_address, address) values (r.id, v_notif, v_home)
      on conflict (employee_id) do update set
        notification_address = coalesce(nullif(public.employee_private.notification_address, ''), excluded.notification_address),
        address = coalesce(nullif(public.employee_private.address, ''), excluded.address);
      n := n + 1;
    end if;
  end loop;
  for v_to in select employee_id from public.finance_owner loop
    perform public.notify(v_to, 'fiches_employes', 'Adresses reprises des notes',
      format('%s fiche(s) complétée(s) avec les adresses écrites dans les notes. Vérifiez dans Équipe.', n), '/equipe', 'adresses-notes-4dec-2');
  end loop;
  raise notice 'Fiches complétées : %', n;
end $$;
