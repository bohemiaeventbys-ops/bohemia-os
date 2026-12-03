-- BOHEMIA OS : fiche matériel verrouillée la veille (3 déc, demandé par la propriétaire)
-- But : plus de « je n'ai pas vu ça hier ». Après l'heure limite (veille à 18 h par défaut, réglable),
-- le matériel d'un événement ne se change plus directement : on fait une demande de modification,
-- validée par la propriétaire, Douae ou Ayoub (permission « sheet.approve »).
-- Chaque ajout tardif est marqué (après verrouillage / après chargement) avec qui et quand, et Ayoub est prévenu.

alter table public.company_settings add column if not exists sheet_lock_hour int not null default 18
  check (sheet_lock_hour between 0 and 23);
alter table public.events add column if not exists loading_done_at timestamptz;
alter table public.events add column if not exists loading_done_by uuid references public.employees (id) on delete set null;
alter table public.event_items add column if not exists late_kind text check (late_kind in ('apres_verrou', 'apres_chargement'));
alter table public.event_items add column if not exists late_at timestamptz;
alter table public.event_items add column if not exists late_by uuid references public.employees (id) on delete set null;
alter table public.event_materials add column if not exists late_kind text check (late_kind in ('apres_verrou', 'apres_chargement'));
alter table public.event_materials add column if not exists late_at timestamptz;
alter table public.event_materials add column if not exists late_by uuid references public.employees (id) on delete set null;

insert into public.permissions (key, label, module, sort_order)
values ('sheet.approve', 'Valider les changements de matériel après l''heure limite', 'Événements', 35)
on conflict (key) do nothing;
insert into public.employee_permissions (employee_id, permission, granted)
select id, 'sheet.approve', true from public.employees
where status = 'actif' and (first_name ilike 'ayoub%' or first_name ilike 'doua%')
on conflict (employee_id, permission) do update set granted = true;

-- Heure limite d'un événement : la veille à sheet_lock_hour (heure du Maroc)
create or replace function public.event_lock_at(p_event uuid)
returns timestamptz language sql stable security definer set search_path = public as $$
  select (((e.event_date - 1)::timestamp + make_interval(hours => coalesce((select sheet_lock_hour from public.company_settings limit 1), 18)))
          at time zone 'Africa/Casablanca')
  from public.events e where e.id = p_event
$$;

create or replace function public.sheet_can_approve()
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin() or public.has_perm('finance.view') or public.has_perm('sheet.approve')
$$;

-- État de la fiche : 'ouverte' | 'verrouillee' | 'chargee'
create or replace function public.event_sheet_state(p_event uuid)
returns text language sql stable security definer set search_path = public as $$
  select case when e.loading_done_at is not null then 'chargee'
              when now() >= public.event_lock_at(e.id) then 'verrouillee'
              else 'ouverte' end
  from public.events e where e.id = p_event
$$;

-- Prévenir Ayoub (qui a validé le chargement) et les valideurs d'un ajout tardif
create or replace function public.sheet_notify_late(p_event uuid, p_what text, p_after_loading boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_name text; v_to uuid; v_by uuid;
begin
  select name, loading_done_by into v_name, v_by from public.events where id = p_event;
  for v_to in
    select distinct x from (
      select v_by as x
      union select ep.employee_id from public.employee_permissions ep join public.employees em on em.id = ep.employee_id
        where ep.permission = 'sheet.approve' and ep.granted and em.status = 'actif'
      union select fo.employee_id from public.finance_owner fo
    ) t where x is not null
  loop
    perform public.notify(v_to, 'fiche_ajout_tardif',
      case when p_after_loading then 'Ajout APRÈS chargement : ' else 'Changement après l''heure limite : ' end || coalesce(p_what, 'matériel'),
      format('« %s »', v_name), '/evenements/' || p_event || '/materiel');
  end loop;
end $$;

-- Garde commune aux deux listes (matériel du dépôt et matières à acheter)
create or replace function public.sheet_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_event uuid; v_state text; v_what text;
begin
  -- Système (service, nettoyage) : pas de contrôle
  if public.current_employee_id() is null then return coalesce(new, old); end if;
  v_event := coalesce(new.event_id, old.event_id);
  v_state := public.event_sheet_state(v_event);
  if v_state is null or v_state = 'ouverte' then return coalesce(new, old); end if;
  -- Changement qui ne touche pas la liste (étapes, retour, consignes) : libre
  if tg_op = 'UPDATE' then
    if tg_table_name = 'event_items' and new.qty is not distinct from old.qty then return new; end if;
    if tg_table_name = 'event_materials' and new.qty is not distinct from old.qty and new.label is not distinct from old.label then return new; end if;
  end if;
  if not public.sheet_can_approve() then
    raise exception 'Fiche bloquée depuis la veille à % h : faites une « demande de modification »',
      coalesce((select sheet_lock_hour from public.company_settings limit 1), 18);
  end if;
  if tg_op = 'DELETE' then return old; end if;
  new.late_kind := case when v_state = 'chargee' then 'apres_chargement' else 'apres_verrou' end;
  new.late_at := now();
  new.late_by := public.current_employee_id();
  if tg_table_name = 'event_items' then
    select name into v_what from public.stock_items where id = new.item_id;
  else
    v_what := new.label;
  end if;
  perform public.sheet_notify_late(v_event, format('%s × %s', new.qty, v_what), v_state = 'chargee');
  return new;
end $$;

drop trigger if exists t_sheet_guard on public.event_items;
create trigger t_sheet_guard before insert or update or delete on public.event_items for each row execute function public.sheet_guard();
drop trigger if exists t_sheet_guard on public.event_materials;
create trigger t_sheet_guard before insert or update or delete on public.event_materials for each row execute function public.sheet_guard();

-- Demandes de modification
create table if not exists public.sheet_change_requests (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  item_id uuid references public.stock_items (id) on delete set null,
  label text check (label is null or length(label) <= 200),
  qty int not null default 1 check (qty > 0),
  note text check (note is null or length(note) <= 500),
  status text not null default 'en_attente' check (status in ('en_attente', 'acceptee', 'refusee')),
  requested_by uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now(),
  decided_by uuid references public.employees (id) on delete set null,
  decided_at timestamptz,
  decision_note text,
  check (item_id is not null or label is not null)
);
create index if not exists sheet_requests_event_idx on public.sheet_change_requests (event_id, created_at desc);
alter table public.sheet_change_requests enable row level security;
drop policy if exists sheet_req_read on public.sheet_change_requests;
create policy sheet_req_read on public.sheet_change_requests for select to authenticated using (public.current_employee_id() is not null);

create or replace function public.sheet_request(p_event uuid, p_item uuid, p_label text, p_qty int, p_note text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_name text; v_what text; v_to uuid;
begin
  if public.current_employee_id() is null then raise exception 'Permission refusée'; end if;
  if p_item is null and coalesce(trim(p_label), '') = '' then raise exception 'Dites ce qu''il faut ajouter'; end if;
  insert into public.sheet_change_requests (event_id, item_id, label, qty, note)
  values (p_event, p_item, nullif(trim(p_label), ''), greatest(coalesce(p_qty, 1), 1), nullif(trim(p_note), ''))
  returning id into v_id;
  select name into v_name from public.events where id = p_event;
  v_what := coalesce((select name from public.stock_items where id = p_item), trim(p_label));
  for v_to in
    select distinct x from (
      select ep.employee_id as x from public.employee_permissions ep join public.employees em on em.id = ep.employee_id
        where ep.permission = 'sheet.approve' and ep.granted and em.status = 'actif'
      union select fo.employee_id from public.finance_owner fo
    ) t where x is not null
  loop
    perform public.notify(v_to, 'fiche_demande', format('Demande d''ajout : %s × %s', greatest(coalesce(p_qty, 1), 1), v_what),
      format('« %s » : à valider', v_name), '/evenements/' || p_event || '/materiel');
  end loop;
  return v_id;
end $$;

create or replace function public.sheet_decide(p_request uuid, p_accept boolean, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare r public.sheet_change_requests; l public.event_items;
begin
  if not public.sheet_can_approve() then raise exception 'Réservé à la propriétaire, Douae et Ayoub'; end if;
  select * into r from public.sheet_change_requests where id = p_request for update;
  if r.id is null or r.status <> 'en_attente' then raise exception 'Demande déjà traitée'; end if;
  if p_accept then
    if r.item_id is not null then
      select * into l from public.event_items where event_id = r.event_id and item_id = r.item_id;
      if l.id is null then
        perform public.stock_reserve(r.event_id, r.item_id, r.qty, r.note);
      elsif l.status = 'reserve' or l.status = 'prepare' then
        update public.event_items set qty = l.qty + r.qty where id = l.id;
      else
        raise exception 'Cet article est déjà chargé : ajoutez-le à la main sur la fiche';
      end if;
    else
      insert into public.event_materials (event_id, label, qty, note) values (r.event_id, r.label, r.qty, r.note);
    end if;
  end if;
  update public.sheet_change_requests set status = case when p_accept then 'acceptee' else 'refusee' end,
    decided_by = public.current_employee_id(), decided_at = now(), decision_note = nullif(trim(p_note), '')
  where id = r.id;
  perform public.notify(r.requested_by, 'fiche_decision',
    case when p_accept then 'Demande acceptée' else 'Demande refusée' end,
    coalesce((select name from public.stock_items where id = r.item_id), r.label), '/evenements/' || r.event_id || '/materiel');
end $$;

-- Ayoub : « Chargement fait » (ou l'annuler)
create or replace function public.event_loading_done(p_event uuid, p_done boolean default true)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.can_move_stock() or public.sheet_can_approve()) then raise exception 'Permission refusée'; end if;
  if p_done then
    update public.events set loading_done_at = now(), loading_done_by = public.current_employee_id() where id = p_event;
  else
    if not public.sheet_can_approve() then raise exception 'Seuls la propriétaire, Douae et Ayoub peuvent annuler'; end if;
    update public.events set loading_done_at = null, loading_done_by = null where id = p_event;
  end if;
end $$;

revoke execute on function public.sheet_request(uuid, uuid, text, int, text) from public, anon;
revoke execute on function public.sheet_decide(uuid, boolean, text) from public, anon;
revoke execute on function public.event_loading_done(uuid, boolean) from public, anon;
revoke execute on function public.sheet_notify_late(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.sheet_request(uuid, uuid, text, int, text) to authenticated;
grant execute on function public.sheet_decide(uuid, boolean, text) to authenticated;
grant execute on function public.event_loading_done(uuid, boolean) to authenticated;
grant execute on function public.event_sheet_state(uuid) to authenticated;
grant execute on function public.event_lock_at(uuid) to authenticated;
grant execute on function public.sheet_can_approve() to authenticated;
