-- Étapes d'un événement : en cours de création → en cours de livraison → installé → désinstallé.
alter table public.events
  add column if not exists uninstalled_at timestamptz,
  add column if not exists uninstalled_by uuid references public.employees (id) on delete set null;

create or replace function public.field_mark(p_event uuid, p_what text, p_value boolean default true)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_ev public.events;
  v_to uuid;
  v_me uuid := public.current_employee_id();
  v_n int;
begin
  if not public.can_field(p_event) then raise exception 'Permission refusée'; end if;
  if p_what = 'livre' then
    update public.events set delivered_at = case when p_value then now() end,
      delivered_by = case when p_value then v_me end where id = p_event;
  elsif p_what = 'facture' then
    update public.events set invoice_handed_at = case when p_value then now() end,
      invoice_handed_by = case when p_value then v_me end where id = p_event;
  elsif p_what = 'installe' then
    update public.events set installed_at = case when p_value then now() end,
      installed_by = case when p_value then v_me end where id = p_event
      returning * into v_ev;
    if p_value then
      select count(*) into v_n from public.field_docs where event_id = p_event and kind = 'photo_installation';
      for v_to in
        select distinct x from (
          select v_ev.manager_id as x
          union select e.id from public.employees e where e.status = 'actif' and e.role = 'admin'
        ) s where x is not null and x <> coalesce(v_me, '00000000-0000-0000-0000-000000000000'::uuid)
      loop
        perform public.notify(v_to, 'terrain', '✅ Installé : ' || coalesce(v_ev.name, ''),
          coalesce((select first_name from public.employees where id = v_me), '') || ' · ' || v_n || ' photo(s)',
          '/evenements/' || p_event || '#installation', 'installe:' || p_event);
      end loop;
    end if;
  elsif p_what = 'desinstalle' then
    update public.events set uninstalled_at = case when p_value then now() end,
      uninstalled_by = case when p_value then v_me end where id = p_event;
  elsif p_what = 'creation' then
    -- revenir à « en cours de création » : on efface les étapes suivantes
    update public.events set delivered_at = null, delivered_by = null, installed_at = null, installed_by = null,
      uninstalled_at = null, uninstalled_by = null where id = p_event;
  else
    raise exception 'Action invalide';
  end if;
end $$;

