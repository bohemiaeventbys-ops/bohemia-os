-- =====================================================================
-- BOHEMIA OS : alertes automatiques avant chaque événement
-- Chaque matin (7 h) et sur la fiche de l'événement :
--   impression pas envoyée (J-5), impression prête pas récupérée (J-1), prestataire pas confirmé (J-3),
--   design pas validé par la cliente (J-7), manque de stock (J-10), aucune équipe (J-3),
--   acompte pas reçu (J-10, Direction / finance seulement).
-- Prévient le responsable de l'événement et la Direction (une fois, puis un rappel à J-1).
-- Nécessite les mises à jour « prestataires » et « impression ». Rejouable sans risque.
-- =====================================================================

-- Permission d'un employé donné (même règle que has_perm, pour les tâches automatiques)
create or replace function public.emp_has_perm(p_emp uuid, p text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select case when e.role = 'admin' then true
      else coalesce(
        (select ep.granted from public.employee_permissions ep where ep.employee_id = e.id and ep.permission = p),
        exists (select 1 from public.role_permissions rp where rp.role = e.role and rp.permission = p))
    end
    from public.employees e where e.id = p_emp and e.status = 'actif'
  ), false)
$$;
revoke execute on function public.emp_has_perm(uuid, text) from public, anon;

-- Les alertes d'un événement à aujourd'hui. « finance » = réservée à la Direction / finance.
create or replace function public.event_alerts_for(p_event uuid)
returns table (code text, title text, anchor text, finance boolean)
language plpgsql stable security definer set search_path = public as $$
declare
  e record;
  d int;
  n int;
  sees_money boolean := auth.uid() is null or public.has_perm('finance.view');
begin
  select * into e from public.events where id = p_event;
  if e is null or e.status in ('annule', 'realise', 'cloture') then return; end if;
  d := e.event_date - public.local_today();
  if d < 0 or d > 14 then return; end if;

  select count(*) into n from public.print_orders where event_id = p_event and status = 'a_preparer';
  if d <= 5 and n > 0 then
    return query select 'impression', format('Impression pas encore envoyée (%s commande%s)', n, case when n > 1 then 's' else '' end), 'impression', false;
  end if;
  select count(*) into n from public.print_orders where event_id = p_event and status in ('envoye', 'pret');
  if d <= 1 and n > 0 then
    return query select 'impression_recup', 'Impression pas encore récupérée', 'impression', false;
  end if;

  select count(*) into n from public.event_services where event_id = p_event and status in ('a_reserver', 'reserve');
  if d <= 3 and n > 0 then
    return query select 'prestataire', format('%s prestataire%s pas encore confirmé%s', n, case when n > 1 then 's' else '' end, case when n > 1 then 's' else '' end), 'prestataires', false;
  end if;

  if d <= 7 and not exists (select 1 from public.design_proofs where event_id = p_event and status = 'valide') then
    return query select 'design', case when exists (select 1 from public.design_proofs where event_id = p_event and status <> 'annule')
      then 'Design pas encore validé par la cliente' else 'Aucun design ajouté' end, 'design', false;
  end if;

  select coalesce(sum(qty_short), 0) into n from public.event_items where event_id = p_event;
  if d <= 10 and n > 0 then
    return query select 'stock', format('Manque de stock : %s article%s', n, case when n > 1 then 's' else '' end), 'materiel', false;
  end if;

  if d <= 3 and not exists (select 1 from public.event_assignments where event_id = p_event) then
    return query select 'equipe', 'Aucune équipe affectée', 'equipe', false;
  end if;

  if sees_money and d <= 10
     and exists (select 1 from public.quotes where event_id = p_event and status = 'accepte')
     and not exists (select 1 from public.payments p where p.event_id = p_event
                     or p.invoice_id in (select id from public.invoices where event_id = p_event)) then
    return query select 'acompte', 'Acompte pas encore reçu', 'calcul', true;
  end if;
end $$;
revoke execute on function public.event_alerts_for(uuid) from public, anon;
grant execute on function public.event_alerts_for(uuid) to authenticated;

-- Tous les matins : prévient le responsable de l'événement et la Direction (finance pour l'acompte)
create or replace function public.notify_event_alerts()
returns int language plpgsql security definer set search_path = public as $$
declare
  e record; a record; r record; d int; k int := 0;
begin
  for e in select id, name, event_date, manager_id from public.events
           where status not in ('annule', 'realise', 'cloture') and event_date between public.local_today() and public.local_today() + 14 loop
    d := e.event_date - public.local_today();
    for a in select * from public.event_alerts_for(e.id) loop
      for r in select x.id from public.employees x
               where x.status = 'actif' and (x.role = 'admin' or (x.id = e.manager_id and not a.finance)
                     or (a.finance and public.emp_has_perm(x.id, 'finance.view'))) loop
        perform public.notify(r.id, 'alerte', a.title, format('%s · %s (J-%s)', e.name, to_char(e.event_date, 'DD/MM'), d),
          '/evenements/' || e.id || '#' || a.anchor, 'alerte:' || a.code || ':' || e.id || ':' || case when d <= 1 then 'j1' else 'avant' end);
        k := k + 1;
      end loop;
    end loop;
  end loop;
  return k;
end $$;
revoke execute on function public.notify_event_alerts() from public, anon, authenticated;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'bohemia-alertes-evenements';
    perform cron.schedule('bohemia-alertes-evenements', '0 7 * * *', 'select public.notify_event_alerts()');
  end if;
end $$;
