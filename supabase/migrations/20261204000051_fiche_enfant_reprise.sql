-- Fiches prestataires : reprise du prénom, de l'âge et du thème pour les anniversaires déjà créés
-- (depuis le nom de l'événement, ses notes et les notes du cake design). Ne remplit que ce qui est vide.
do $$
declare r record; v_txt text; v_name text; v_age text; v_theme text; n int := 0; o uuid;
begin
  for r in select e.id, e.name, e.notes, e.child_name, e.child_age, e.theme,
                  (select string_agg(coalesce(l.note, ''), E'\n') from public.event_service_lines l where l.event_id = e.id) as lnotes
           from public.events e
           where e.event_type = 'anniversaire' and (e.child_name is null or e.child_age is null or e.theme is null) loop
    v_txt := coalesce(r.name, '') || E'\n' || coalesce(r.notes, '') || E'\n' || coalesce(r.lnotes, '');
    v_name := coalesce(
      (regexp_match(coalesce(r.lnotes, ''), 'Pour\s+([[:alpha:]][[:alpha:]''\- ]{1,30}?)\s*(,|·|$)'))[1],
      (regexp_match(coalesce(r.name, ''), '[Aa][Nn][Nn][Ii][Vv][[:alpha:]]*\.?\s+(?:de\s+|d''\s*)?([[:upper:]][[:alpha:]''\-]{1,25})'))[1]);
    if v_name ~* '^(formule|happy|simple|prestige|sur|mesure|bebe|bébé)$' then v_name := null; end if;
    v_age := (regexp_match(v_txt, '(\d{1,2})\s*ans', 'i'))[1];
    v_theme := nullif(trim((regexp_match(v_txt, 'th[eè]me\s*[:\-–]?\s*([^\n·,]+)', 'i'))[1]), '');
    if (r.child_name is null and v_name is not null) or (r.child_age is null and v_age is not null) or (r.theme is null and v_theme is not null) then
      update public.events set child_name = coalesce(child_name, trim(v_name)), child_age = coalesce(child_age, v_age), theme = coalesce(theme, v_theme)
       where id = r.id;
      n := n + 1;
    end if;
  end loop;
  for o in select employee_id from public.finance_owner loop
    perform public.notify(o, 'fiches_prestataires', 'Fiches prestataires',
      format('Prénom / âge / thème repris pour %s anniversaire(s). Vérifiez dans « Modifier » de chaque événement.', n), '/evenements', 'fiche-enfant-4dec');
  end loop;
end $$;
