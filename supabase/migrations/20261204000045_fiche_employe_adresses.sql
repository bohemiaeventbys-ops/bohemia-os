-- BOHEMIA OS : fiche employé complétée (4 déc, demandé par la propriétaire)
-- - Adresse de notification (courrier, abandon de poste…) et adresse d'habitation (colonne address existante).
-- - Contact d'urgence : nom, téléphone, lien (père, mère, frère, ami…).
-- - Reprise de ce que Rita avait écrit dans les notes de chaque fiche (adresses, actif / inactif), sans effacer les notes.
alter table public.employee_private add column if not exists notification_address text;
alter table public.employee_private add column if not exists emergency_relation text;

do $$
declare r record; v_notif text; v_home text; v_status text; n_addr int := 0; n_status int := 0; v_to uuid;
begin
  for r in select id, notes, status from public.employees where coalesce(notes, '') <> '' loop
    v_notif := nullif(trim((regexp_match(r.notes, 'adresse\s+(?:de\s+)?notification\s*[:\-–]?\s*([^\n\r]+)', 'i'))[1]), '');
    v_home := nullif(trim((regexp_match(r.notes, 'adresse\s+(?:d.\s*)?habitation\s*[:\-–]?\s*([^\n\r]+)', 'i'))[1]), '');
    if v_notif is not null or v_home is not null then
      insert into public.employee_private (employee_id, notification_address, address)
      values (r.id, v_notif, v_home)
      on conflict (employee_id) do update set
        notification_address = coalesce(public.employee_private.notification_address, excluded.notification_address),
        address = coalesce(public.employee_private.address, excluded.address);
      n_addr := n_addr + 1;
    end if;
    -- Statut écrit seul sur une ligne (« inactif », « Statut : inactif »…)
    v_status := lower((regexp_match(r.notes, '(?:^|\n)\s*(?:statut\s*[:\-–]?\s*)?(inactif|actif)\s*(?:\n|$)', 'i'))[1]);
    if v_status is not null and v_status::public.employee_status <> r.status and r.status <> 'suspendu' then
      update public.employees set status = v_status::public.employee_status where id = r.id;
      n_status := n_status + 1;
    end if;
  end loop;
  for v_to in select employee_id from public.finance_owner loop
    perform public.notify(v_to, 'fiches_employes', 'Fiches employés complétées',
      format('Repris des notes : adresses pour %s employé(s), statut actif/inactif pour %s. Vérifiez dans Équipe.', n_addr, n_status),
      '/equipe', 'fiches-notes-4dec');
  end loop;
end $$;
