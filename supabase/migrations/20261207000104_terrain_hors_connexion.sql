-- =====================================================================
-- BOHEMIA OS : terrain hors connexion
-- - Les personnes affectées (équipe OU affectations par rôle) ont accès au terrain de l'événement
-- - Pointage sur place (arrivée / départ sur le lieu), heure du téléphone + heure de réception
-- - Checklist d'installation, avec détection des conflits (deux personnes modifient la même case)
-- - Preuve de livraison (photo) dans les documents terrain
-- Toutes les écritures portent un identifiant du téléphone (client_uid) : jamais de doublon.
-- =====================================================================

create or replace function public.can_field(p_event uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.can_move_stock() or public.has_perm('events.manage')
    or exists (select 1 from public.event_team t where t.event_id = p_event and t.employee_id = public.current_employee_id())
    or exists (select 1 from public.event_assignments a where a.event_id = p_event and a.employee_id = public.current_employee_id())
$$;

alter table public.field_docs drop constraint if exists field_docs_kind_check;
alter table public.field_docs add constraint field_docs_kind_check
  check (kind in ('bl', 'facture', 'photo_installation', 'probleme', 'manque', 'abime', 'preuve_livraison'));

-- ---------------------------------------------------------------------
-- Pointage sur place (n'entre pas dans le pointage du bureau ni dans ses règles de wifi)
-- ---------------------------------------------------------------------
create table if not exists public.field_punches (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  employee_id uuid not null references public.employees (id) on delete cascade default public.current_employee_id(),
  kind text not null check (kind in ('arrivee', 'depart')),
  punched_at timestamptz not null,                -- heure du téléphone
  received_at timestamptz not null default now(), -- arrivée au serveur
  lat numeric(9, 6), lng numeric(9, 6),
  client_uid text unique
);
create index if not exists field_punches_event_idx on public.field_punches (event_id, punched_at);
alter table public.field_punches enable row level security;
drop policy if exists fpunch_read on public.field_punches;
create policy fpunch_read on public.field_punches for select to authenticated
  using (employee_id = public.current_employee_id() or public.has_perm('attendance.view_all') or public.has_perm('events.manage'));
drop trigger if exists t_audit on public.field_punches;
create trigger t_audit after insert or update or delete on public.field_punches for each row execute function public.audit_trigger();

create or replace function public.field_punch(p_event uuid, p_kind text, p_at timestamptz, p_client_uid text, p_lat numeric default null, p_lng numeric default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_last text;
begin
  if not public.can_field(p_event) then raise exception 'Vous n''êtes pas affecté(e) à cet événement'; end if;
  if p_kind not in ('arrivee', 'depart') then raise exception 'Action invalide'; end if;
  if p_client_uid is not null and exists (select 1 from public.field_punches where client_uid = p_client_uid) then
    return jsonb_build_object('ok', true, 'status', 'deja_recu');
  end if;
  -- l'heure du téléphone ne peut pas être dans le futur ni vieille de plus de 3 jours
  if p_at > now() + interval '10 minutes' or p_at < now() - interval '3 days' then raise exception 'Heure du téléphone invalide'; end if;
  select kind into v_last from public.field_punches where event_id = p_event and employee_id = public.current_employee_id() order by punched_at desc limit 1;
  if p_kind = 'arrivee' and v_last = 'arrivee' then return jsonb_build_object('ok', false, 'status', 'deja', 'error', 'Arrivée déjà pointée sur ce lieu.'); end if;
  if p_kind = 'depart' and v_last is distinct from 'arrivee' then return jsonb_build_object('ok', false, 'status', 'ordre', 'error', 'Pointez d''abord votre arrivée.'); end if;
  insert into public.field_punches (event_id, kind, punched_at, lat, lng, client_uid) values (p_event, p_kind, p_at, p_lat, p_lng, p_client_uid);
  return jsonb_build_object('ok', true, 'status', 'ok');
end $$;
revoke execute on function public.field_punch(uuid, text, timestamptz, text, numeric, numeric) from public, anon;
grant execute on function public.field_punch(uuid, text, timestamptz, text, numeric, numeric) to authenticated;

-- ---------------------------------------------------------------------
-- Checklist d'installation
-- ---------------------------------------------------------------------
create table if not exists public.event_checklist (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  label text not null check (length(trim(label)) > 0 and length(label) <= 200),
  sort_order int not null default 100,
  done boolean not null default false,
  updated_by uuid references public.employees (id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (event_id, label)
);
alter table public.event_checklist enable row level security;
drop policy if exists checklist_read on public.event_checklist;
create policy checklist_read on public.event_checklist for select to authenticated using (public.can_field(event_id));
drop trigger if exists t_audit on public.event_checklist;
create trigger t_audit after insert or update or delete on public.event_checklist for each row execute function public.audit_trigger();

create table if not exists public.field_conflicts (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  what text not null,
  mine text, theirs text,
  by_employee uuid references public.employees (id) on delete set null default public.current_employee_id(),
  other_employee uuid references public.employees (id) on delete set null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
alter table public.field_conflicts enable row level security;
drop policy if exists fconf_read on public.field_conflicts;
create policy fconf_read on public.field_conflicts for select to authenticated using (public.can_field(event_id));

-- Cases par défaut (créées au premier besoin)
create or replace function public.checklist_ensure(p_event uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.can_field(p_event) then return; end if;
  insert into public.event_checklist (event_id, label, sort_order)
  select p_event, x.l, x.o from (values
    ('Matériel déchargé et compté', 10), ('Mobilier installé', 20), ('Décor et design posés', 30),
    ('Photos de l''installation prises', 40), ('Lieu propre, déchets emportés', 50), ('Cliente a vu le résultat', 60)) as x(l, o)
  on conflict (event_id, label) do nothing;
end $$;
revoke execute on function public.checklist_ensure(uuid) from public, anon;
grant execute on function public.checklist_ensure(uuid) to authenticated;

-- Cocher / décocher. p_base = date de la case vue par le téléphone : si quelqu'un d'autre l'a changée depuis, conflit.
create or replace function public.checklist_set(p_item uuid, p_done boolean, p_base timestamptz, p_force boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.event_checklist; v_name text;
begin
  select * into c from public.event_checklist where id = p_item for update;
  if c.id is null or not public.can_field(c.event_id) then raise exception 'Permission refusée'; end if;
  if c.done = p_done then return jsonb_build_object('ok', true, 'status', 'deja'); end if;
  if not p_force and p_base is not null and c.updated_at > p_base + interval '1 second' and c.updated_by is distinct from public.current_employee_id() then
    select first_name into v_name from public.employees where id = c.updated_by;
    insert into public.field_conflicts (event_id, what, mine, theirs, other_employee)
    values (c.event_id, c.label, case when p_done then 'coché' else 'décoché' end, case when c.done then 'coché' else 'décoché' end, c.updated_by);
    return jsonb_build_object('ok', false, 'status', 'conflit', 'error',
      format('« %s » a été %s par %s pendant que vous étiez hors connexion.', c.label, case when c.done then 'coché' else 'décoché' end, coalesce(v_name, 'un collègue')));
  end if;
  update public.event_checklist set done = p_done, updated_by = public.current_employee_id(), updated_at = now() where id = p_item;
  return jsonb_build_object('ok', true, 'status', 'ok');
end $$;
revoke execute on function public.checklist_set(uuid, boolean, timestamptz, boolean) from public, anon;
grant execute on function public.checklist_set(uuid, boolean, timestamptz, boolean) to authenticated;
