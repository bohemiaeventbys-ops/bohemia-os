-- =====================================================================
-- BOHEMIA OS : étiquettes QR et scan du mobilier
-- - Chaque article a une référence lisible (M-0042). Les pièces suivies à l'unité
--   ont en plus une référence individuelle (M-0042-03). Le QR code ne contient
--   QUE cette référence (aucune autre donnée).
-- - Scan au chargement et au retour : réservé / chargé / revenu / manquant / abîmé,
--   note et photo d'état, pas de double comptage, conflits de réservation signalés.
-- - Chaque scan porte un identifiant créé par le téléphone (client_uid) : un renvoi
--   après coupure réseau ne compte jamais deux fois.
-- =====================================================================

create sequence if not exists public.stock_ref_seq;
alter table public.stock_items add column if not exists ref_code text;
alter table public.stock_items add column if not exists track_units boolean not null default false;
update public.stock_items set ref_code = 'M-' || lpad(nextval('public.stock_ref_seq')::text, 4, '0') where ref_code is null;
alter table public.stock_items alter column ref_code set default ('M-' || lpad(nextval('public.stock_ref_seq')::text, 4, '0'));
create unique index if not exists stock_items_ref_idx on public.stock_items (ref_code);

create table if not exists public.stock_units (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.stock_items (id) on delete cascade,
  ref_code text not null unique,
  num int not null,
  state text not null default 'bon' check (state in ('bon', 'a_reparer', 'casse', 'perdu')),
  note text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (item_id, num)
);
alter table public.stock_units enable row level security;
drop policy if exists units_read on public.stock_units;
create policy units_read on public.stock_units for select to authenticated using (true);
drop policy if exists units_write on public.stock_units;
create policy units_write on public.stock_units for all to authenticated using (public.has_perm('stock.manage')) with check (public.has_perm('stock.manage'));
drop trigger if exists t_audit on public.stock_units;
create trigger t_audit after insert or update or delete on public.stock_units for each row execute function public.audit_trigger();

-- « Suivre à l'unité » : crée une référence par pièce (jusqu'à la quantité totale)
create or replace function public.stock_track_units(p_item uuid, p_on boolean)
returns int language plpgsql security definer set search_path = public as $$
declare i public.stock_items; n int; have int;
begin
  if not public.has_perm('stock.manage') then raise exception 'Permission refusée'; end if;
  select * into i from public.stock_items where id = p_item for update;
  if i.id is null then raise exception 'Article introuvable'; end if;
  update public.stock_items set track_units = p_on where id = p_item;
  if not p_on then return 0; end if;
  n := i.qty_good + i.qty_repair + i.qty_broken;
  select coalesce(max(num), 0) into have from public.stock_units where item_id = p_item;
  insert into public.stock_units (item_id, ref_code, num)
  select p_item, i.ref_code || '-' || lpad(g::text, 2, '0'), g from generate_series(have + 1, n) g;
  return greatest(n - have, 0);
end $$;
revoke execute on function public.stock_track_units(uuid, boolean) from public, anon;
grant execute on function public.stock_track_units(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------
-- Scans
-- ---------------------------------------------------------------------
create table if not exists public.stock_scans (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  item_id uuid not null references public.stock_items (id) on delete cascade,
  unit_id uuid references public.stock_units (id) on delete set null,
  mode text not null check (mode in ('chargement', 'retour')),
  qty int not null default 1 check (qty > 0),
  condition text not null default 'bon' check (condition in ('bon', 'abime')),
  note text check (note is null or length(note) <= 500),
  photo_path text,
  client_uid text unique,
  scanned_at timestamptz not null default now(),   -- heure sur le téléphone (hors connexion possible)
  received_at timestamptz not null default now(),  -- arrivée au serveur
  voided boolean not null default false,
  by_employee uuid references public.employees (id) on delete set null default public.current_employee_id()
);
create index if not exists stock_scans_event_idx on public.stock_scans (event_id, item_id, mode) where not voided;
-- Une pièce suivie à l'unité ne compte qu'une fois par événement et par sens
create unique index if not exists stock_scans_unit_once on public.stock_scans (event_id, unit_id, mode) where unit_id is not null and not voided;
alter table public.stock_scans enable row level security;
drop policy if exists scans_read on public.stock_scans;
create policy scans_read on public.stock_scans for select to authenticated using (public.can_field(event_id));
drop trigger if exists t_audit on public.stock_scans;
create trigger t_audit after insert or update or delete on public.stock_scans for each row execute function public.audit_trigger();

-- Référence lue → article (et pièce)
create or replace function public.scan_resolve(p_code text)
returns table (item_id uuid, unit_id uuid, ref_code text, name text, photo_path text, track_units boolean)
language sql stable security definer set search_path = public as $$
  with c as (select upper(trim(p_code)) as code)
  select i.id, u.id, u.ref_code, i.name, i.photo_path, i.track_units
  from c join public.stock_units u on upper(u.ref_code) = c.code join public.stock_items i on i.id = u.item_id
  where public.current_employee_id() is not null
  union all
  select i.id, null, i.ref_code, i.name, i.photo_path, i.track_units
  from c join public.stock_items i on upper(i.ref_code) = c.code
  where public.current_employee_id() is not null
  limit 1
$$;
revoke execute on function public.scan_resolve(text) from public, anon;
grant execute on function public.scan_resolve(text) to authenticated;

create or replace function public.scan_record(p_event uuid, p_code text, p_mode text, p_qty int default 1, p_condition text default 'bon',
  p_note text default null, p_photo text default null, p_client_uid text default null, p_scanned_at timestamptz default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r record;
  l public.event_items;
  v_loaded int; v_back int; v_other text; v_avail int;
  v_qty int := greatest(coalesce(p_qty, 1), 1);
begin
  if not public.can_field(p_event) then raise exception 'Permission refusée'; end if;
  if p_mode not in ('chargement', 'retour') then raise exception 'Mode invalide'; end if;
  if p_condition not in ('bon', 'abime') then raise exception 'État invalide'; end if;
  -- Déjà reçu (renvoi après coupure) : rien de plus
  if p_client_uid is not null and exists (select 1 from public.stock_scans where client_uid = p_client_uid) then
    return jsonb_build_object('ok', true, 'status', 'deja_recu');
  end if;
  select * into r from public.scan_resolve(p_code);
  if r.item_id is null then return jsonb_build_object('ok', false, 'status', 'inconnu', 'error', 'Référence inconnue : ' || coalesce(p_code, '')); end if;
  if r.track_units and r.unit_id is null then
    return jsonb_build_object('ok', false, 'status', 'unite', 'error', 'Scannez l''étiquette de la pièce (référence à l''unité).', 'name', r.name);
  end if;
  if r.unit_id is not null then v_qty := 1; end if;

  select * into l from public.event_items where event_id = p_event and item_id = r.item_id;
  if l.id is null then
    return jsonb_build_object('ok', false, 'status', 'non_reserve', 'error', '« ' || r.name || ' » n''est pas réservé pour cet événement.', 'name', r.name);
  end if;

  if r.unit_id is not null and exists (select 1 from public.stock_scans where event_id = p_event and unit_id = r.unit_id and mode = p_mode and not voided) then
    return jsonb_build_object('ok', false, 'status', 'deja', 'error', r.ref_code || ' est déjà compté.', 'name', r.name);
  end if;

  select coalesce(sum(qty) filter (where mode = 'chargement'), 0), coalesce(sum(qty) filter (where mode = 'retour'), 0)
  into v_loaded, v_back from public.stock_scans where event_id = p_event and item_id = r.item_id and not voided;

  if p_mode = 'chargement' and v_loaded + v_qty > l.qty then
    return jsonb_build_object('ok', false, 'status', 'trop', 'error', format('Déjà %s/%s chargé(s) pour « %s ».', v_loaded, l.qty, r.name), 'name', r.name);
  end if;
  if p_mode = 'retour' and v_back + v_qty > greatest(v_loaded, case when l.status in ('charge', 'retourne') then l.qty else 0 end) then
    return jsonb_build_object('ok', false, 'status', 'trop', 'error', format('Tout est déjà revenu pour « %s ».', r.name), 'name', r.name);
  end if;

  -- Conflit : la même pièce est encore sortie pour un autre événement
  if p_mode = 'chargement' and r.unit_id is not null then
    select e.name into v_other from public.stock_scans s join public.events e on e.id = s.event_id
    where s.unit_id = r.unit_id and s.mode = 'chargement' and not s.voided and s.event_id <> p_event
      and not exists (select 1 from public.stock_scans b where b.unit_id = r.unit_id and b.event_id = s.event_id and b.mode = 'retour' and not b.voided)
    limit 1;
    if v_other is not null then
      return jsonb_build_object('ok', false, 'status', 'conflit', 'error', r.ref_code || ' est encore sorti pour « ' || v_other || ' ».', 'name', r.name);
    end if;
  end if;

  insert into public.stock_scans (event_id, item_id, unit_id, mode, qty, condition, note, photo_path, client_uid, scanned_at)
  values (p_event, r.item_id, r.unit_id, p_mode, v_qty, p_condition, nullif(trim(p_note), ''), p_photo, p_client_uid, coalesce(p_scanned_at, now()));

  -- Tout est chargé : la ligne passe « chargé » (sortie de stock enregistrée une fois)
  if p_mode = 'chargement' and v_loaded + v_qty = l.qty and l.status in ('reserve', 'prepare') then
    update public.event_items set status = 'charge', loaded_by = public.current_employee_id(), loaded_at = now() where id = l.id;
    insert into public.stock_movements (item_id, event_id, kind, qty, detail) values (l.item_id, l.event_id, 'sortie', l.qty, 'Chargé (scan)');
  end if;
  if p_condition = 'abime' and r.unit_id is not null then
    update public.stock_units set state = 'a_reparer', note = coalesce(nullif(trim(p_note), ''), note) where id = r.unit_id;
  end if;

  v_avail := public.stock_available(r.item_id, p_event);
  return jsonb_build_object('ok', true, 'status', 'ok', 'name', r.name, 'ref', r.ref_code,
    'loaded', v_loaded + case when p_mode = 'chargement' then v_qty else 0 end,
    'back', v_back + case when p_mode = 'retour' then v_qty else 0 end, 'reserved', l.qty,
    'conflict', v_avail < l.qty);
end $$;
revoke execute on function public.scan_record(uuid, text, text, int, text, text, text, text, timestamptz) from public, anon;
grant execute on function public.scan_record(uuid, text, text, int, text, text, text, text, timestamptz) to authenticated;

-- Annuler un scan fait par erreur (tracé)
create or replace function public.scan_void(p_scan uuid)
returns void language plpgsql security definer set search_path = public as $$
declare s public.stock_scans;
begin
  select * into s from public.stock_scans where id = p_scan;
  if s.id is null or not public.can_field(s.event_id) then raise exception 'Permission refusée'; end if;
  if s.by_employee <> public.current_employee_id() and not public.can_move_stock() then raise exception 'Seul le dépôt peut annuler le scan d''un collègue'; end if;
  update public.stock_scans set voided = true where id = p_scan;
end $$;
revoke execute on function public.scan_void(uuid) from public, anon;
grant execute on function public.scan_void(uuid) to authenticated;

-- Résumé par ligne : réservé, chargé, revenu bon / abîmé, manquant, conflit de réservation
create or replace function public.event_scan_summary(p_event uuid)
returns table (line_id uuid, item_id uuid, name text, ref_code text, photo_path text, track_units boolean, status text,
  reserved int, loaded int, back_ok int, back_damaged int, missing int, available int)
language sql stable security definer set search_path = public as $$
  select l.id, i.id, i.name, i.ref_code, i.photo_path, i.track_units, l.status::text, l.qty,
    coalesce(sum(s.qty) filter (where s.mode = 'chargement'), 0)::int,
    coalesce(sum(s.qty) filter (where s.mode = 'retour' and s.condition = 'bon'), 0)::int,
    coalesce(sum(s.qty) filter (where s.mode = 'retour' and s.condition = 'abime'), 0)::int,
    greatest(coalesce(sum(s.qty) filter (where s.mode = 'chargement'), 0) - coalesce(sum(s.qty) filter (where s.mode = 'retour'), 0), 0)::int,
    public.stock_available(i.id, p_event)
  from public.event_items l join public.stock_items i on i.id = l.item_id
  left join public.stock_scans s on s.event_id = l.event_id and s.item_id = l.item_id and not s.voided
  where l.event_id = p_event and public.can_field(p_event)
  group by l.id, i.id
  order by i.name
$$;
revoke execute on function public.event_scan_summary(uuid) from public, anon;
grant execute on function public.event_scan_summary(uuid) to authenticated;

-- Fin du retour (dépôt) : enregistre le retour de chaque ligne d'après les scans (bon / à réparer / manquant)
create or replace function public.scan_close_return(p_event uuid, p_note text default null)
returns int language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  if not public.can_move_stock() then raise exception 'Réservé au dépôt'; end if;
  for r in select * from public.event_scan_summary(p_event) where status = 'charge' loop
    perform public.stock_return(r.line_id, r.back_ok, r.back_damaged, 0, r.reserved - r.back_ok - r.back_damaged,
      coalesce(p_note, case when r.reserved - r.back_ok - r.back_damaged > 0 or r.back_damaged > 0 then 'Constaté au scan du retour' end), null);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.scan_close_return(uuid, text) from public, anon;
grant execute on function public.scan_close_return(uuid, text) to authenticated;
