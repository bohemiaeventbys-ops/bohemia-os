-- BOHEMIA OS : alerte au magasinier et au chauffeur à chaque changement du mobilier d'un événement (3 déc)
-- Prévenus : Ayoub (responsable du dépôt), les personnes « magasinier » et « chauffeur » de l'équipe de l'événement,
-- et celui qui a validé le chargement. Une seule notification par personne et par minute (paniers de plusieurs articles).
create or replace function public.notify_furniture_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_event uuid; v_name text; v_date date; v_item text; v_what text; v_to uuid; v_key text;
begin
  if public.current_employee_id() is null then return null; end if;   -- système / nettoyage
  v_event := coalesce(new.event_id, old.event_id);
  select name, event_date into v_name, v_date from public.events where id = v_event;
  if v_name is null or v_date < public.local_today() then return null; end if;  -- événement passé ou supprimé
  select name into v_item from public.stock_items where id = coalesce(new.item_id, old.item_id);
  if tg_op = 'INSERT' then v_what := format('Ajouté : %s × %s', new.qty, v_item);
  elsif tg_op = 'DELETE' then v_what := format('Retiré : %s', v_item);
  else
    if new.qty is not distinct from old.qty and new.finish is not distinct from old.finish
       and new.color is not distinct from old.color and new.note is not distinct from old.note then return null; end if;
    v_what := case when new.qty is distinct from old.qty then format('Quantité changée : %s (%s → %s)', v_item, old.qty, new.qty)
                   else format('Consigne changée : %s', v_item) end;
  end if;
  v_key := 'mobilier-' || v_event || '-' || to_char(now() at time zone 'Africa/Casablanca', 'YYYYMMDDHH24MI');
  for v_to in
    select distinct x from (
      select a.employee_id as x from public.event_assignments a where a.event_id = v_event and a.role in ('magasinier', 'chauffeur')
      union select dm.employee_id from public.department_managers dm join public.departments d on d.id = dm.department_id where d.code = 'DEP'
      union select id from public.employees where status = 'actif' and first_name ilike 'ayoub%'
      union select loading_done_by from public.events where id = v_event
    ) t join public.employees e on e.id = t.x and e.status = 'actif'
  loop
    -- même minute : on complète la notification déjà envoyée
    update public.notifications set body = left(body || ' · ' || v_what, 1000), read_at = null
    where recipient_id = v_to and dedupe_key = v_key;
    if found then continue; end if;
    perform public.notify(v_to, 'mobilier_change', format('Mobilier modifié : « %s » (%s)', v_name, to_char(v_date, 'DD/MM')),
      v_what, '/evenements/' || v_event || '/materiel', v_key);
  end loop;
  return null;
end $$;
revoke execute on function public.notify_furniture_change() from public, anon, authenticated;

drop trigger if exists t_notify_furniture on public.event_items;
create trigger t_notify_furniture after insert or update or delete on public.event_items
  for each row execute function public.notify_furniture_change();
