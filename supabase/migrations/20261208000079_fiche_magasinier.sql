-- BOHEMIA OS : fiche magasinier (8 déc)
-- Pour chaque article réservé sur un événement, le magasinier indique son état
-- (bon / mauvais / n'existe pas / pas disponible) et s'il faut le réparer ou le peindre.
-- La quantité ne change pas : la fiche verrouillée la veille (sheet_guard) laisse passer.

alter table public.event_items
  add column if not exists etat text check (etat in ('bon', 'mauvais', 'inexistant', 'indispo')),
  add column if not exists a_reparer boolean not null default false,
  add column if not exists a_peindre boolean not null default false,
  add column if not exists etat_by uuid references public.employees (id) on delete set null,
  add column if not exists etat_at timestamptz;

create or replace function public.stock_set_etat(p_line uuid, p_etat text, p_reparer boolean, p_peindre boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  l public.event_items;
  v_name text; v_date date; v_mgr uuid; v_item text; v_what text; v_to uuid;
begin
  if not public.can_move_stock() then raise exception 'Permission refusée'; end if;
  if p_etat is not null and p_etat not in ('bon', 'mauvais', 'inexistant', 'indispo') then raise exception 'État invalide'; end if;
  select * into l from public.event_items where id = p_line for update;
  if l.id is null then raise exception 'Ligne introuvable'; end if;

  update public.event_items
     set etat = p_etat, a_reparer = coalesce(p_reparer, false), a_peindre = coalesce(p_peindre, false),
         etat_by = public.current_employee_id(), etat_at = now()
   where id = p_line;

  -- Problème signalé : prévenir le responsable de l'événement et la propriétaire
  if p_etat in ('mauvais', 'inexistant', 'indispo') and p_etat is distinct from l.etat then
    select name, event_date, manager_id into v_name, v_date, v_mgr from public.events where id = l.event_id;
    select name into v_item from public.stock_items where id = l.item_id;
    v_what := format('%s × %s : %s', l.qty, v_item,
      case p_etat when 'mauvais' then 'mauvais état' when 'inexistant' then 'n''existe pas' else 'pas disponible' end);
    for v_to in
      select distinct x from (
        select v_mgr as x
        union select employee_id from public.finance_owner
      ) t join public.employees e on e.id = t.x and e.status = 'actif'
      where t.x is distinct from public.current_employee_id()
    loop
      perform public.notify(v_to, 'magasin_probleme', format('Dépôt : problème sur « %s » (%s)', v_name, to_char(v_date, 'DD/MM')),
        v_what, '/evenements/' || l.event_id || '/magasin', 'magasin-' || p_line || '-' || p_etat);
    end loop;
  end if;
end $$;
revoke execute on function public.stock_set_etat(uuid, text, boolean, boolean) from public, anon;
grant execute on function public.stock_set_etat(uuid, text, boolean, boolean) to authenticated;
