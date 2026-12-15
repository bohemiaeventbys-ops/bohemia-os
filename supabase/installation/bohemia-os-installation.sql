-- BOHEMIA OS : installation complète en une fois (Supabase > SQL Editor > New query > coller > Run)
-- Généré à partir de supabase/migrations/ (110 fichiers).


-- ==================== 20261120000001_fondations.sql ====================
-- =====================================================================
-- BOHEMIA OS — Migration 1 : fondations (Phase 1 + Phase 2)
-- Organisation, employés, rôles & permissions, horaires, pointage,
-- tâches, événements (socle), congés (socle), notifications, journal.
-- Fuseau horaire métier : Africa/Casablanca. Devise : MAD.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- Types énumérés
-- ---------------------------------------------------------------------
create type public.app_role as enum ('admin', 'manager', 'employee');
create type public.employee_status as enum ('actif', 'inactif', 'suspendu');
create type public.punch_kind as enum ('arrivee', 'sortie', 'retour', 'depart');
create type public.day_status as enum (
  'a_l_heure', 'en_retard', 'sortie_autorisee', 'journee_terminee',
  'absent', 'conge', 'maladie', 'recuperation'
);
create type public.task_status as enum (
  'a_faire', 'en_cours', 'bloque', 'en_attente', 'a_verifier', 'a_corriger', 'valide', 'termine'
);
create type public.task_priority as enum ('basse', 'normale', 'haute', 'urgente');
create type public.event_type as enum (
  'mariage', 'anniversaire', 'baby_shower', 'bapteme', 'corporate', 'ramadan', 'stand', 'ohmybox', 'autre'
);
create type public.event_status as enum (
  'prospect', 'devis_envoye', 'confirme', 'en_preparation', 'pret', 'realise', 'cloture', 'annule'
);
create type public.leave_type as enum ('conge', 'absence', 'maladie', 'retard', 'sortie_autorisee', 'recuperation');
create type public.leave_status as enum ('en_attente', 'validee', 'refusee', 'annulee');

-- ---------------------------------------------------------------------
-- Paramètres de l'entreprise (une seule ligne)
-- ---------------------------------------------------------------------
create table public.company_settings (
  id boolean primary key default true check (id),
  company_name text not null default 'Bohemia Events',
  timezone text not null default 'Africa/Casablanca',
  currency text not null default 'MAD',
  overdue_notify_management boolean not null default true,
  updated_at timestamptz not null default now()
);
insert into public.company_settings default values;

-- ---------------------------------------------------------------------
-- Horaires de travail configurables
-- days : {"1":{"start":"09:00","end":"18:00"}, ...} (1 = lundi … 7 = dimanche)
-- un jour absent de l'objet = jour non travaillé
-- ---------------------------------------------------------------------
create table public.work_schedules (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  days jsonb not null default '{}'::jsonb,
  grace_minutes int not null default 10 check (grace_minutes between 0 and 120),
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index work_schedules_one_default on public.work_schedules (is_default) where is_default;

-- ---------------------------------------------------------------------
-- Départements (modifiables depuis l'interface)
-- ---------------------------------------------------------------------
create table public.departments (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  code text unique,
  description text,
  scope text[] not null default '{}',        -- domaines gérés (affichage)
  color text not null default '#A39382',     -- teinte douce pour le calendrier
  sort_order int not null default 100,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Employés (un employé peut exister sans compte de connexion)
-- ---------------------------------------------------------------------
create table public.employees (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references auth.users (id) on delete set null,
  first_name text not null,
  last_name text not null default '',
  email text,
  phone text,
  job_title text,
  department_id uuid references public.departments (id) on delete set null,
  role public.app_role not null default 'employee',
  status public.employee_status not null default 'actif',
  hire_date date,
  schedule_id uuid references public.work_schedules (id) on delete set null,
  photo_path text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index employees_department_idx on public.employees (department_id);

-- PIN de pointage : table séparée, jamais lisible depuis l'API
create table public.employee_pins (
  employee_id uuid primary key references public.employees (id) on delete cascade,
  pin_hash text not null,
  failed_attempts int not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);

-- Responsables de département (plusieurs possibles : Khaoula & Siham, Ayoub & Mohamed)
create table public.department_managers (
  department_id uuid not null references public.departments (id) on delete cascade,
  employee_id uuid not null references public.employees (id) on delete cascade,
  primary key (department_id, employee_id)
);

-- ---------------------------------------------------------------------
-- Permissions : valeurs par défaut par rôle + surcharges par utilisateur
-- ---------------------------------------------------------------------
create table public.permissions (
  key text primary key,
  label text not null,
  module text not null,
  sort_order int not null default 100
);

create table public.role_permissions (
  role public.app_role not null,
  permission text not null references public.permissions (key) on delete cascade,
  primary key (role, permission)
);

create table public.employee_permissions (
  employee_id uuid not null references public.employees (id) on delete cascade,
  permission text not null references public.permissions (key) on delete cascade,
  granted boolean not null,           -- true = accordée, false = retirée
  primary key (employee_id, permission)
);

-- ---------------------------------------------------------------------
-- Fonctions d'identité et d'autorisation (SECURITY DEFINER, sans récursion RLS)
-- ---------------------------------------------------------------------
create or replace function public.current_employee_id()
returns uuid language sql stable security definer set search_path = public as $$
  select id from public.employees where user_id = auth.uid() and status = 'actif'
$$;

create or replace function public.current_role()
returns public.app_role language sql stable security definer set search_path = public as $$
  select role from public.employees where user_id = auth.uid() and status = 'actif'
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select role = 'admin' from public.employees where user_id = auth.uid() and status = 'actif'), false)
$$;

create or replace function public.has_perm(p text)
returns boolean language sql stable security definer set search_path = public as $$
  with me as (
    select id, role from public.employees where user_id = auth.uid() and status = 'actif'
  )
  select coalesce((
    select case
      when me.role = 'admin' then true
      else coalesce(
        (select ep.granted from public.employee_permissions ep where ep.employee_id = me.id and ep.permission = p),
        exists (select 1 from public.role_permissions rp where rp.role = me.role and rp.permission = p)
      )
    end
    from me
  ), false)
$$;

-- Départements dont l'utilisateur courant est responsable
create or replace function public.managed_department_ids()
returns setof uuid language sql stable security definer set search_path = public as $$
  select dm.department_id from public.department_managers dm
  where dm.employee_id = public.current_employee_id()
$$;

create or replace function public.manages_employee(emp uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.employees e
    where e.id = emp and e.department_id in (select public.managed_department_ids())
  )
$$;

-- ---------------------------------------------------------------------
-- Journal d'audit générique (qui, quoi, quand, avant/après)
-- ---------------------------------------------------------------------
create table public.audit_log (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  actor_user_id uuid,
  actor_employee_id uuid,
  table_name text not null,
  record_id text,
  action text not null,               -- INSERT / UPDATE / DELETE / ou action métier
  summary text,
  old_data jsonb,
  new_data jsonb
);
create index audit_log_table_record_idx on public.audit_log (table_name, record_id);
create index audit_log_occurred_idx on public.audit_log (occurred_at desc);

create or replace function public.audit_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_id text;
begin
  if tg_op in ('UPDATE', 'DELETE') then v_old := to_jsonb(old) - 'pin_hash'; end if;
  if tg_op in ('INSERT', 'UPDATE') then v_new := to_jsonb(new) - 'pin_hash'; end if;
  if tg_op = 'UPDATE' and v_old - 'updated_at' = v_new - 'updated_at' then
    return new;
  end if;
  v_id := coalesce(v_new ->> 'id', v_old ->> 'id', v_new ->> 'employee_id', v_old ->> 'employee_id');
  insert into public.audit_log (actor_user_id, actor_employee_id, table_name, record_id, action, old_data, new_data)
  values (auth.uid(), public.current_employee_id(), tg_table_name, v_id, tg_op, v_old, v_new);
  return coalesce(new, old);
end $$;

create or replace function public.log_action(p_table text, p_record text, p_action text, p_summary text, p_data jsonb default null)
returns void language sql security definer set search_path = public as $$
  insert into public.audit_log (actor_user_id, actor_employee_id, table_name, record_id, action, summary, new_data)
  values (auth.uid(), public.current_employee_id(), p_table, p_record, p_action, p_summary, p_data)
$$;

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------
-- Événements (socle — enrichi en Phase 3 : fiches techniques, sous-sections)
-- ---------------------------------------------------------------------
create table public.events (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  event_type public.event_type not null default 'autre',
  status public.event_status not null default 'confirme',
  client_name text,
  client_phone text,
  event_date date not null,
  address text,
  delivery_at timestamptz,
  setup_at timestamptz,
  start_at timestamptz,
  end_at timestamptz,
  teardown_at timestamptz,
  manager_id uuid references public.employees (id) on delete set null,
  budget_mad numeric(12, 2),
  notes text,
  created_by uuid references public.employees (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index events_date_idx on public.events (event_date);

create table public.event_team (
  event_id uuid not null references public.events (id) on delete cascade,
  employee_id uuid not null references public.employees (id) on delete cascade,
  role_label text,
  primary key (event_id, employee_id)
);

-- ---------------------------------------------------------------------
-- Pointage
-- time_punches : pointages bruts, jamais supprimés (annulés via correction)
-- attendance_days : synthèse par employé et par jour (recalculée)
-- attendance_corrections : toute correction (auteur, date, motif, avant/après)
-- kiosk_devices : ordinateurs autorisés à servir de kiosque
-- ---------------------------------------------------------------------
create table public.kiosk_devices (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  token_hash text not null unique,
  allowed_ip text,                        -- facultatif : IP publique du bureau
  is_active boolean not null default true,
  created_by uuid references public.employees (id) on delete set null,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz
);

create table public.time_punches (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees (id) on delete cascade,
  work_date date not null,
  kind public.punch_kind not null,
  punched_at timestamptz not null default now(),
  source text not null default 'kiosque' check (source in ('kiosque', 'correction')),
  kiosk_id uuid references public.kiosk_devices (id) on delete set null,
  voided boolean not null default false,
  created_at timestamptz not null default now()
);
create index time_punches_emp_date_idx on public.time_punches (employee_id, work_date);

create table public.attendance_days (
  employee_id uuid not null references public.employees (id) on delete cascade,
  work_date date not null,
  scheduled_start time,
  scheduled_end time,
  first_in timestamptz,
  last_out timestamptz,
  status public.day_status not null,
  late_minutes int not null default 0,
  worked_minutes int not null default 0,
  overtime_minutes int not null default 0,
  manual_status boolean not null default false,  -- statut fixé par la direction
  note text,
  updated_at timestamptz not null default now(),
  primary key (employee_id, work_date)
);
create index attendance_days_date_idx on public.attendance_days (work_date);

create table public.attendance_corrections (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees (id) on delete cascade,
  work_date date not null,
  punch_id uuid references public.time_punches (id) on delete set null,
  action text not null check (action in ('ajout', 'modification', 'annulation', 'statut')),
  old_value jsonb,
  new_value jsonb,
  reason text not null check (length(trim(reason)) >= 3),
  corrected_by uuid not null references public.employees (id),
  corrected_at timestamptz not null default now()
);
create index attendance_corrections_emp_idx on public.attendance_corrections (employee_id, work_date);

-- ---------------------------------------------------------------------
-- Congés & absences (socle — écrans complets en Phase 6)
-- ---------------------------------------------------------------------
create table public.leave_requests (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees (id) on delete cascade,
  leave_type public.leave_type not null default 'conge',
  start_date date not null,
  end_date date not null,
  comment text,
  status public.leave_status not null default 'en_attente',
  reviewed_by uuid references public.employees (id) on delete set null,
  reviewed_at timestamptz,
  review_comment text,
  created_at timestamptz not null default now(),
  check (end_date >= start_date)
);
create index leave_requests_dates_idx on public.leave_requests (start_date, end_date);

-- ---------------------------------------------------------------------
-- Tâches
-- ---------------------------------------------------------------------
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) > 0),
  description text,
  instructions text,
  expected_result text,
  assignee_id uuid references public.employees (id) on delete set null,
  department_id uuid references public.departments (id) on delete set null,
  event_id uuid references public.events (id) on delete set null,
  priority public.task_priority not null default 'normale',
  status public.task_status not null default 'a_faire',
  planned_date date,             -- jour de réalisation prévu (planning)
  planned_time time,             -- heure de réalisation prévue
  due_date date,
  due_time time,
  requires_validation boolean not null default true,
  blocked_reason text,
  started_at timestamptz,
  submitted_at timestamptz,
  completed_at timestamptz,
  source_task_id uuid references public.tasks (id) on delete set null,  -- duplication
  created_by uuid references public.employees (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index tasks_assignee_idx on public.tasks (assignee_id, status);
create index tasks_planned_idx on public.tasks (planned_date);
create index tasks_due_idx on public.tasks (due_date);
create index tasks_event_idx on public.tasks (event_id);

create table public.task_collaborators (
  task_id uuid not null references public.tasks (id) on delete cascade,
  employee_id uuid not null references public.employees (id) on delete cascade,
  primary key (task_id, employee_id)
);

create table public.task_comments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  author_id uuid not null references public.employees (id),
  body text not null check (length(trim(body)) > 0),
  created_at timestamptz not null default now()
);
create index task_comments_task_idx on public.task_comments (task_id, created_at);

create table public.task_attachments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  storage_path text not null,
  file_name text not null,
  mime_type text,
  size_bytes bigint,
  uploaded_by uuid references public.employees (id) on delete set null,
  created_at timestamptz not null default now()
);

-- Historique lisible des tâches (statuts, réassignations, deadlines…)
create table public.task_history (
  id bigint generated always as identity primary key,
  task_id uuid not null references public.tasks (id) on delete cascade,
  actor_id uuid references public.employees (id) on delete set null,
  action text not null,
  details jsonb,
  created_at timestamptz not null default now()
);
create index task_history_task_idx on public.task_history (task_id, created_at);

-- ---------------------------------------------------------------------
-- Notifications internes
-- ---------------------------------------------------------------------
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.employees (id) on delete cascade,
  kind text not null,
  title text not null,
  body text,
  link text,
  dedupe_key text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_recipient_idx on public.notifications (recipient_id, read_at, created_at desc);
create unique index notifications_dedupe_idx on public.notifications (recipient_id, dedupe_key) where dedupe_key is not null;

create or replace function public.notify(p_recipient uuid, p_kind text, p_title text, p_body text, p_link text, p_dedupe text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_recipient is null then return; end if;
  -- on ne se notifie pas soi-même
  if p_recipient = public.current_employee_id() then return; end if;
  insert into public.notifications (recipient_id, kind, title, body, link, dedupe_key)
  values (p_recipient, p_kind, p_title, p_body, p_link, p_dedupe)
  on conflict (recipient_id, dedupe_key) where dedupe_key is not null do nothing;
end $$;

-- =====================================================================
-- Triggers updated_at + audit
-- =====================================================================
create trigger t_touch before update on public.work_schedules for each row execute function public.touch_updated_at();
create trigger t_touch before update on public.departments for each row execute function public.touch_updated_at();
create trigger t_touch before update on public.employees for each row execute function public.touch_updated_at();
create trigger t_touch before update on public.events for each row execute function public.touch_updated_at();
create trigger t_touch before update on public.tasks for each row execute function public.touch_updated_at();

create trigger t_audit after insert or update or delete on public.departments for each row execute function public.audit_trigger();
create trigger t_audit after insert or update or delete on public.employees for each row execute function public.audit_trigger();
create trigger t_audit after insert or update or delete on public.department_managers for each row execute function public.audit_trigger();
create trigger t_audit after insert or update or delete on public.employee_permissions for each row execute function public.audit_trigger();
create trigger t_audit after insert or update or delete on public.role_permissions for each row execute function public.audit_trigger();
create trigger t_audit after insert or update or delete on public.work_schedules for each row execute function public.audit_trigger();
create trigger t_audit after insert or update or delete on public.events for each row execute function public.audit_trigger();
create trigger t_audit after insert or update or delete on public.tasks for each row execute function public.audit_trigger();
create trigger t_audit after insert or update or delete on public.attendance_corrections for each row execute function public.audit_trigger();
create trigger t_audit after insert or update or delete on public.kiosk_devices for each row execute function public.audit_trigger();
create trigger t_audit after insert or update or delete on public.leave_requests for each row execute function public.audit_trigger();
create trigger t_audit after update on public.company_settings for each row execute function public.audit_trigger();

-- =====================================================================
-- Pointage : logique métier côté base (heure serveur, jamais l'heure du poste)
-- =====================================================================
create or replace function public.local_today()
returns date language sql stable as $$
  select (now() at time zone 'Africa/Casablanca')::date
$$;

-- Horaire prévu d'un employé pour une date (null si jour non travaillé)
create or replace function public.scheduled_hours(p_employee uuid, p_date date, out start_t time, out end_t time, out grace int)
language plpgsql stable security definer set search_path = public as $$
declare
  s public.work_schedules;
  d jsonb;
begin
  select ws.* into s from public.employees e
  left join public.work_schedules ws on ws.id = e.schedule_id
  where e.id = p_employee;
  if s.id is null then
    select * into s from public.work_schedules where is_default limit 1;
  end if;
  if s.id is null then return; end if;
  d := s.days -> extract(isodow from p_date)::int::text;
  grace := s.grace_minutes;
  if d is null or d ->> 'start' is null then return; end if;
  start_t := (d ->> 'start')::time;
  end_t := (d ->> 'end')::time;
end $$;

-- Recalcule la synthèse d'une journée à partir des pointages non annulés
create or replace function public.recompute_attendance_day(p_employee uuid, p_date date)
returns void language plpgsql security definer set search_path = public as $$
declare
  sh record;
  p record;
  v_first timestamptz;
  v_last_out timestamptz;
  v_last_kind public.punch_kind;
  v_open timestamptz;
  v_worked int := 0;
  v_late int := 0;
  v_sched_start timestamptz;
  v_sched_minutes int := 0;
  v_status public.day_status;
  v_existing public.attendance_days;
begin
  select * into sh from public.scheduled_hours(p_employee, p_date);
  select * into v_existing from public.attendance_days where employee_id = p_employee and work_date = p_date;

  for p in
    select kind, punched_at from public.time_punches
    where employee_id = p_employee and work_date = p_date and not voided
    order by punched_at
  loop
    if p.kind in ('arrivee', 'retour') then
      if v_first is null then v_first := p.punched_at; end if;
      v_open := p.punched_at;
    elsif p.kind in ('sortie', 'depart') and v_open is not null then
      v_worked := v_worked + floor(extract(epoch from (p.punched_at - v_open)) / 60)::int;
      v_open := null;
      if p.kind = 'depart' then v_last_out := p.punched_at; end if;
    end if;
    v_last_kind := p.kind;
  end loop;

  -- aucun pointage valide : on supprime la synthèse sauf statut manuel
  if v_first is null then
    if v_existing.manual_status then
      update public.attendance_days set first_in = null, last_out = null, worked_minutes = 0,
        late_minutes = 0, overtime_minutes = 0, updated_at = now()
      where employee_id = p_employee and work_date = p_date;
    else
      delete from public.attendance_days where employee_id = p_employee and work_date = p_date;
    end if;
    return;
  end if;

  if sh.start_t is not null then
    v_sched_start := (p_date + sh.start_t) at time zone 'Africa/Casablanca';
    v_late := greatest(0, floor(extract(epoch from (v_first - v_sched_start)) / 60)::int);
    if v_late <= coalesce(sh.grace, 0) then v_late := 0; end if;
    v_sched_minutes := floor(extract(epoch from (sh.end_t - sh.start_t)) / 60)::int;
  end if;

  v_status := case
    when v_last_kind = 'depart' then 'journee_terminee'
    when v_last_kind = 'sortie' then 'sortie_autorisee'
    when v_late > 0 then 'en_retard'
    else 'a_l_heure'
  end;

  insert into public.attendance_days as a (employee_id, work_date, scheduled_start, scheduled_end, first_in, last_out,
    status, late_minutes, worked_minutes, overtime_minutes, updated_at)
  values (p_employee, p_date, sh.start_t, sh.end_t, v_first, v_last_out, v_status, v_late, v_worked,
    case when v_last_kind = 'depart' and v_sched_minutes > 0 then greatest(0, v_worked - v_sched_minutes) else 0 end, now())
  on conflict (employee_id, work_date) do update set
    scheduled_start = excluded.scheduled_start,
    scheduled_end = excluded.scheduled_end,
    first_in = excluded.first_in,
    last_out = excluded.last_out,
    status = case when a.manual_status then a.status else excluded.status end,
    late_minutes = excluded.late_minutes,
    worked_minutes = excluded.worked_minutes,
    overtime_minutes = excluded.overtime_minutes,
    updated_at = now();
end $$;

-- Liste des employés pour l'écran kiosque (poste autorisé uniquement)
create or replace function public.kiosk_employees(p_token text)
returns table (id uuid, first_name text, last_name text, photo_path text, department text, last_kind public.punch_kind, has_pin boolean)
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_kiosk uuid;
begin
  select k.id into v_kiosk from public.kiosk_devices k
  where k.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and k.is_active;
  if v_kiosk is null then raise exception 'KIOSQUE_NON_AUTORISE'; end if;
  update public.kiosk_devices set last_seen_at = now() where kiosk_devices.id = v_kiosk;
  return query
    select e.id, e.first_name, e.last_name, e.photo_path, d.name,
      (select tp.kind from public.time_punches tp
        where tp.employee_id = e.id and tp.work_date = public.local_today() and not tp.voided
        order by tp.punched_at desc limit 1),
      exists (select 1 from public.employee_pins ep where ep.employee_id = e.id)
    from public.employees e
    left join public.departments d on d.id = e.department_id
    where e.status = 'actif'
    order by e.first_name, e.last_name;
end $$;

-- Pointage depuis le kiosque : vérifie le poste, le PIN, la séquence logique
create or replace function public.kiosk_punch(p_token text, p_employee uuid, p_pin text, p_kind public.punch_kind, p_ip text default null)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_kiosk public.kiosk_devices;
  v_pin public.employee_pins;
  v_last public.punch_kind;
  v_today date := public.local_today();
  v_now timestamptz := now();
  v_day public.attendance_days;
  v_emp public.employees;
begin
  select * into v_kiosk from public.kiosk_devices
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and is_active;
  if v_kiosk.id is null then
    return jsonb_build_object('ok', false, 'error', 'Ce poste n''est pas autorisé pour le pointage.');
  end if;
  if v_kiosk.allowed_ip is not null and coalesce(p_ip, '') <> v_kiosk.allowed_ip then
    return jsonb_build_object('ok', false, 'error', 'Pointage refusé : réseau non autorisé.');
  end if;

  select * into v_emp from public.employees where id = p_employee and status = 'actif';
  if v_emp.id is null then
    return jsonb_build_object('ok', false, 'error', 'Employé introuvable ou inactif.');
  end if;

  select * into v_pin from public.employee_pins where employee_id = p_employee for update;
  if v_pin.employee_id is null then
    return jsonb_build_object('ok', false, 'error', 'Aucun code PIN défini. Contactez la direction.');
  end if;
  if v_pin.locked_until is not null and v_pin.locked_until > v_now then
    return jsonb_build_object('ok', false, 'error', 'Trop de tentatives. Réessayez dans quelques minutes.');
  end if;
  if extensions.crypt(p_pin, v_pin.pin_hash) <> v_pin.pin_hash then
    update public.employee_pins set
      failed_attempts = failed_attempts + 1,
      locked_until = case when failed_attempts + 1 >= 5 then v_now + interval '5 minutes' else null end
    where employee_id = p_employee;
    return jsonb_build_object('ok', false, 'error', 'Code PIN incorrect.');
  end if;
  update public.employee_pins set failed_attempts = 0, locked_until = null where employee_id = p_employee;

  select kind into v_last from public.time_punches
  where employee_id = p_employee and work_date = v_today and not voided
  order by punched_at desc limit 1;

  if p_kind = 'arrivee' and v_last is not null then
    return jsonb_build_object('ok', false, 'error', 'Arrivée déjà enregistrée aujourd''hui.');
  elsif p_kind = 'sortie' and (v_last is null or v_last not in ('arrivee', 'retour')) then
    return jsonb_build_object('ok', false, 'error', 'Vous devez être présent pour déclarer une sortie.');
  elsif p_kind = 'retour' and (v_last is distinct from 'sortie') then
    return jsonb_build_object('ok', false, 'error', 'Aucune sortie en cours.');
  elsif p_kind = 'depart' and (v_last is null or v_last not in ('arrivee', 'retour')) then
    return jsonb_build_object('ok', false, 'error', case when v_last = 'depart' then 'Départ déjà enregistré.' when v_last = 'sortie' then 'Pointez votre retour avant le départ.' else 'Aucune arrivée enregistrée aujourd''hui.' end);
  end if;

  insert into public.time_punches (employee_id, work_date, kind, punched_at, source, kiosk_id)
  values (p_employee, v_today, p_kind, v_now, 'kiosque', v_kiosk.id);

  perform public.recompute_attendance_day(p_employee, v_today);
  select * into v_day from public.attendance_days where employee_id = p_employee and work_date = v_today;

  return jsonb_build_object(
    'ok', true,
    'employee', trim(v_emp.first_name || ' ' || v_emp.last_name),
    'kind', p_kind,
    'at', v_now,
    'status', v_day.status,
    'late_minutes', v_day.late_minutes,
    'worked_minutes', v_day.worked_minutes,
    'overtime_minutes', v_day.overtime_minutes
  );
end $$;

-- Définir / changer le PIN (direction ou permission employees.manage)
create or replace function public.set_employee_pin(p_employee uuid, p_pin text)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if not public.has_perm('employees.manage') then raise exception 'Permission refusée'; end if;
  if p_pin !~ '^[0-9]{4,6}$' then raise exception 'Le PIN doit contenir 4 à 6 chiffres'; end if;
  insert into public.employee_pins (employee_id, pin_hash) values (p_employee, extensions.crypt(p_pin, extensions.gen_salt('bf', 8)))
  on conflict (employee_id) do update set pin_hash = excluded.pin_hash, failed_attempts = 0, locked_until = null, updated_at = now();
  perform public.log_action('employee_pins', p_employee::text, 'PIN', 'Code PIN défini ou modifié');
end $$;

-- Corrections de pointage : uniquement via cette fonction, toujours tracées
create or replace function public.correct_punch(
  p_action text,              -- 'ajout' | 'modification' | 'annulation'
  p_employee uuid,
  p_date date,
  p_reason text,
  p_punch uuid default null,
  p_kind public.punch_kind default null,
  p_time timestamptz default null
) returns void language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := public.current_employee_id();
  v_old public.time_punches;
  v_new_id uuid;
begin
  if not (public.has_perm('attendance.correct')) then raise exception 'Permission refusée'; end if;
  if p_reason is null or length(trim(p_reason)) < 3 then raise exception 'Le motif est obligatoire'; end if;
  if p_employee = v_me and not public.is_admin() then raise exception 'Vous ne pouvez pas corriger votre propre pointage'; end if;

  if p_action = 'ajout' then
    if p_kind is null or p_time is null then raise exception 'Type et heure requis'; end if;
    insert into public.time_punches (employee_id, work_date, kind, punched_at, source)
    values (p_employee, p_date, p_kind, p_time, 'correction') returning id into v_new_id;
    insert into public.attendance_corrections (employee_id, work_date, punch_id, action, old_value, new_value, reason, corrected_by)
    values (p_employee, p_date, v_new_id, 'ajout', null, jsonb_build_object('kind', p_kind, 'at', p_time), p_reason, v_me);
  elsif p_action in ('modification', 'annulation') then
    select * into v_old from public.time_punches where id = p_punch and employee_id = p_employee and not voided;
    if v_old.id is null then raise exception 'Pointage introuvable'; end if;
    -- le pointage d'origine n'est jamais modifié : il est annulé, et remplacé si besoin
    update public.time_punches set voided = true where id = v_old.id;
    if p_action = 'modification' then
      insert into public.time_punches (employee_id, work_date, kind, punched_at, source)
      values (p_employee, p_date, coalesce(p_kind, v_old.kind), coalesce(p_time, v_old.punched_at), 'correction')
      returning id into v_new_id;
    end if;
    insert into public.attendance_corrections (employee_id, work_date, punch_id, action, old_value, new_value, reason, corrected_by)
    values (p_employee, p_date, v_old.id, p_action,
      jsonb_build_object('kind', v_old.kind, 'at', v_old.punched_at),
      case when p_action = 'modification' then jsonb_build_object('kind', coalesce(p_kind, v_old.kind), 'at', coalesce(p_time, v_old.punched_at), 'punch_id', v_new_id) end,
      p_reason, v_me);
  else
    raise exception 'Action inconnue';
  end if;

  perform public.recompute_attendance_day(p_employee, p_date);
end $$;

-- Statut manuel d'une journée (absent, congé, maladie, récupération…) — tracé
create or replace function public.set_day_status(p_employee uuid, p_date date, p_status public.day_status, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_old public.attendance_days;
begin
  if not public.has_perm('attendance.correct') then raise exception 'Permission refusée'; end if;
  if p_reason is null or length(trim(p_reason)) < 3 then raise exception 'Le motif est obligatoire'; end if;
  select * into v_old from public.attendance_days where employee_id = p_employee and work_date = p_date;
  insert into public.attendance_days (employee_id, work_date, status, manual_status, note)
  values (p_employee, p_date, p_status, true, p_reason)
  on conflict (employee_id, work_date) do update set status = excluded.status, manual_status = true, note = excluded.note, updated_at = now();
  insert into public.attendance_corrections (employee_id, work_date, action, old_value, new_value, reason, corrected_by)
  values (p_employee, p_date, 'statut',
    case when v_old.employee_id is not null then jsonb_build_object('status', v_old.status, 'manual', v_old.manual_status) end,
    jsonb_build_object('status', p_status), p_reason, public.current_employee_id());
end $$;

-- Rétablir le statut calculé automatiquement
create or replace function public.clear_day_status(p_employee uuid, p_date date, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_old public.attendance_days;
begin
  if not public.has_perm('attendance.correct') then raise exception 'Permission refusée'; end if;
  if p_reason is null or length(trim(p_reason)) < 3 then raise exception 'Le motif est obligatoire'; end if;
  select * into v_old from public.attendance_days where employee_id = p_employee and work_date = p_date;
  if v_old.employee_id is null or not v_old.manual_status then return; end if;
  update public.attendance_days set manual_status = false, note = null where employee_id = p_employee and work_date = p_date;
  delete from public.attendance_days where employee_id = p_employee and work_date = p_date and first_in is null;
  insert into public.attendance_corrections (employee_id, work_date, action, old_value, new_value, reason, corrected_by)
  values (p_employee, p_date, 'statut', jsonb_build_object('status', v_old.status, 'manual', true), jsonb_build_object('status', 'automatique'), p_reason, public.current_employee_id());
  perform public.recompute_attendance_day(p_employee, p_date);
end $$;

-- =====================================================================
-- Tâches : visibilité, transitions de statut, historique, notifications
-- =====================================================================
create or replace function public.can_see_task(p_task uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.tasks t
    where t.id = p_task and (
      public.has_perm('tasks.view_all')
      or t.assignee_id = public.current_employee_id()
      or t.created_by = public.current_employee_id()
      or t.department_id in (select public.managed_department_ids())
      or exists (select 1 from public.task_collaborators c where c.task_id = t.id and c.employee_id = public.current_employee_id())
    )
  )
$$;

create or replace function public.can_manage_task(p_task uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.tasks t
    where t.id = p_task and (
      public.has_perm('tasks.manage')
      or t.created_by = public.current_employee_id()
      or t.department_id in (select public.managed_department_ids())
    )
  )
$$;

create or replace function public.status_label(s public.task_status)
returns text language sql immutable as $$
  select case s
    when 'a_faire' then 'À faire' when 'en_cours' then 'En cours' when 'bloque' then 'Bloqué'
    when 'en_attente' then 'En attente' when 'a_verifier' then 'À vérifier' when 'a_corriger' then 'À corriger'
    when 'valide' then 'Validé' when 'termine' then 'Terminé' end
$$;

-- Changement de statut par l'employé (ou un responsable), avec règles de transition
create or replace function public.task_set_status(p_task uuid, p_status public.task_status, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  t public.tasks;
  v_me uuid := public.current_employee_id();
  v_manager boolean;
  v_worker boolean;
begin
  select * into t from public.tasks where id = p_task for update;
  if t.id is null then raise exception 'Tâche introuvable'; end if;
  v_manager := public.can_manage_task(p_task) or (public.has_perm('tasks.validate') and public.can_see_task(p_task));
  v_worker := t.assignee_id = v_me or exists (select 1 from public.task_collaborators c where c.task_id = p_task and c.employee_id = v_me);
  if not (v_manager or v_worker) then raise exception 'Permission refusée'; end if;

  if not v_manager then
    -- règles pour l'employé
    if p_status in ('valide', 'a_corriger') then raise exception 'Seule la direction peut valider ou demander une correction'; end if;
    if p_status = 'termine' and t.requires_validation then raise exception 'Cette tâche doit être soumise à validation'; end if;
    if t.status in ('valide', 'termine') then raise exception 'Tâche déjà clôturée'; end if;
  end if;
  if p_status = 'bloque' and coalesce(trim(p_note), '') = '' then raise exception 'Indiquez la raison du blocage'; end if;
  if p_status = 'a_corriger' and coalesce(trim(p_note), '') = '' then raise exception 'Indiquez ce qui doit être corrigé'; end if;

  update public.tasks set
    status = p_status,
    blocked_reason = case when p_status = 'bloque' then p_note else null end,
    started_at = case when p_status = 'en_cours' and started_at is null then now() else started_at end,
    submitted_at = case when p_status = 'a_verifier' then now() else submitted_at end,
    completed_at = case when p_status in ('valide', 'termine') then now() when p_status in ('a_faire', 'en_cours', 'a_corriger') then null else completed_at end
  where id = p_task;

  if p_note is not null and length(trim(p_note)) > 0 then
    insert into public.task_comments (task_id, author_id, body)
    values (p_task, v_me, '[' || public.status_label(p_status) || '] ' || p_note);
  end if;
end $$;

create or replace function public.tasks_after_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := public.current_employee_id();
  v_link text := '/taches/' || new.id;
  v_mgr uuid;
begin
  if tg_op = 'INSERT' then
    insert into public.task_history (task_id, actor_id, action, details)
    values (new.id, v_me, 'creation', jsonb_build_object('assignee_id', new.assignee_id, 'due_date', new.due_date, 'status', new.status));
    perform public.notify(new.assignee_id, 'tache_attribuee', 'Nouvelle tâche : ' || new.title,
      case when new.due_date is not null then 'Échéance le ' || to_char(new.due_date, 'DD/MM/YYYY') end, v_link);
    return new;
  end if;

  if new.status is distinct from old.status then
    insert into public.task_history (task_id, actor_id, action, details)
    values (new.id, v_me, 'statut', jsonb_build_object('de', old.status, 'vers', new.status, 'raison', new.blocked_reason));
    if new.status = 'a_verifier' then
      perform public.notify(new.created_by, 'tache_a_verifier', 'À vérifier : ' || new.title, 'La tâche a été soumise à validation.', v_link);
      for v_mgr in select dm.employee_id from public.department_managers dm where dm.department_id = new.department_id and dm.employee_id is distinct from new.created_by loop
        perform public.notify(v_mgr, 'tache_a_verifier', 'À vérifier : ' || new.title, 'La tâche a été soumise à validation.', v_link);
      end loop;
    elsif new.status = 'bloque' then
      perform public.notify(new.created_by, 'tache_bloquee', 'Tâche bloquée : ' || new.title, new.blocked_reason, v_link);
      for v_mgr in select dm.employee_id from public.department_managers dm where dm.department_id = new.department_id and dm.employee_id is distinct from new.created_by loop
        perform public.notify(v_mgr, 'tache_bloquee', 'Tâche bloquée : ' || new.title, new.blocked_reason, v_link);
      end loop;
    elsif new.status = 'termine' and new.assignee_id is distinct from new.created_by then
      perform public.notify(new.created_by, 'tache_terminee', 'Tâche terminée : ' || new.title, null, v_link);
      perform public.notify(new.assignee_id, 'tache_terminee', 'Tâche clôturée : ' || new.title, null, v_link);
    elsif new.status in ('valide', 'a_corriger') then
      perform public.notify(new.assignee_id, 'tache_' || new.status,
        case when new.status = 'valide' then 'Tâche validée : ' else 'Correction demandée : ' end || new.title, null, v_link);
    end if;
  end if;

  if new.assignee_id is distinct from old.assignee_id then
    insert into public.task_history (task_id, actor_id, action, details)
    values (new.id, v_me, 'reassignation', jsonb_build_object('de', old.assignee_id, 'vers', new.assignee_id));
    perform public.notify(new.assignee_id, 'tache_attribuee', 'Nouvelle tâche : ' || new.title,
      case when new.due_date is not null then 'Échéance le ' || to_char(new.due_date, 'DD/MM/YYYY') end, v_link);
  end if;

  if (new.due_date, new.due_time) is distinct from (old.due_date, old.due_time) then
    insert into public.task_history (task_id, actor_id, action, details)
    values (new.id, v_me, 'deadline', jsonb_build_object('de', concat_ws(' ', old.due_date, old.due_time), 'vers', concat_ws(' ', new.due_date, new.due_time)));
    perform public.notify(new.assignee_id, 'tache_modifiee', 'Échéance modifiée : ' || new.title,
      coalesce('Nouvelle échéance le ' || to_char(new.due_date, 'DD/MM/YYYY'), 'Échéance retirée'), v_link);
  elsif (new.title, new.description, new.instructions, new.expected_result, new.planned_date, new.planned_time, new.priority, new.event_id)
        is distinct from (old.title, old.description, old.instructions, old.expected_result, old.planned_date, old.planned_time, old.priority, old.event_id)
        and new.assignee_id is not distinct from old.assignee_id then
    insert into public.task_history (task_id, actor_id, action, details) values (new.id, v_me, 'modification', null);
    perform public.notify(new.assignee_id, 'tache_modifiee', 'Tâche modifiée : ' || new.title, null, v_link,
      'mod:' || new.id || ':' || to_char(now(), 'YYYYMMDDHH24MI'));
  end if;
  return new;
end $$;
create trigger t_tasks_after after insert or update on public.tasks for each row execute function public.tasks_after_change();

create or replace function public.task_comment_after_insert()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  t public.tasks;
begin
  select * into t from public.tasks where id = new.task_id;
  if new.author_id <> coalesce(t.assignee_id, '00000000-0000-0000-0000-000000000000') then
    perform public.notify(t.assignee_id, 'commentaire', 'Commentaire sur : ' || t.title, left(new.body, 140), '/taches/' || t.id);
  end if;
  if new.author_id <> coalesce(t.created_by, '00000000-0000-0000-0000-000000000000') and t.created_by is distinct from t.assignee_id then
    perform public.notify(t.created_by, 'commentaire', 'Commentaire sur : ' || t.title, left(new.body, 140), '/taches/' || t.id);
  end if;
  return new;
end $$;
create trigger t_comment_after after insert on public.task_comments for each row execute function public.task_comment_after_insert();

create or replace function public.task_collaborator_after_insert()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  t public.tasks;
begin
  select * into t from public.tasks where id = new.task_id;
  perform public.notify(new.employee_id, 'tache_collaboration', 'Vous collaborez sur : ' || t.title, null, '/taches/' || t.id);
  return new;
end $$;
create trigger t_collab_after after insert on public.task_collaborators for each row execute function public.task_collaborator_after_insert();

-- Dupliquer une tâche (avec décalage de jours facultatif)
create or replace function public.duplicate_task(p_task uuid, p_shift_days int default 0)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_new uuid;
begin
  if not (public.has_perm('tasks.create') and public.can_see_task(p_task)) then raise exception 'Permission refusée'; end if;
  insert into public.tasks (title, description, instructions, expected_result, assignee_id, department_id, event_id, priority,
    planned_date, planned_time, due_date, due_time, requires_validation, source_task_id, created_by)
  select title, description, instructions, expected_result, assignee_id, department_id, event_id, priority,
    planned_date + p_shift_days, planned_time, due_date + p_shift_days, due_time, requires_validation, id, public.current_employee_id()
  from public.tasks where id = p_task
  returning id into v_new;
  insert into public.task_collaborators (task_id, employee_id)
  select v_new, employee_id from public.task_collaborators where task_id = p_task;
  return v_new;
end $$;

-- Dupliquer un planning hebdomadaire (toutes les tâches planifiées d'une semaine → semaine suivante)
create or replace function public.duplicate_week(p_week_start date, p_target_start date, p_department uuid default null, p_employee uuid default null)
returns int language plpgsql security definer set search_path = public as $$
declare
  r record;
  n int := 0;
begin
  if not public.has_perm('tasks.create') then raise exception 'Permission refusée'; end if;
  for r in
    select id from public.tasks
    where planned_date between p_week_start and p_week_start + 6
      and (p_department is null or department_id = p_department)
      and (p_employee is null or assignee_id = p_employee)
      and public.can_see_task(id)
  loop
    perform public.duplicate_task(r.id, p_target_start - p_week_start);
    n := n + 1;
  end loop;
  return n;
end $$;

-- Alerte des tâches en retard (à planifier toutes les 15 min via pg_cron)
create or replace function public.notify_overdue_tasks()
returns int language plpgsql security definer set search_path = public as $$
declare
  r record;
  n int := 0;
  v_now_local timestamp := now() at time zone 'Africa/Casablanca';
  v_admin uuid;
  v_notify_mgmt boolean;
begin
  select overdue_notify_management into v_notify_mgmt from public.company_settings;
  for r in
    select t.* from public.tasks t
    where t.status not in ('valide', 'termine', 'a_verifier')
      and t.due_date is not null
      and (t.due_date + coalesce(t.due_time, time '23:59')) < v_now_local
  loop
    insert into public.notifications (recipient_id, kind, title, body, link, dedupe_key)
    select r.assignee_id, 'tache_en_retard', 'Tâche en retard : ' || r.title, 'Échéance dépassée.', '/taches/' || r.id, 'overdue:' || r.id
    where r.assignee_id is not null
    on conflict (recipient_id, dedupe_key) where dedupe_key is not null do nothing;
    if v_notify_mgmt then
      for v_admin in
        select id from public.employees where role = 'admin' and status = 'actif'
        union select employee_id from public.department_managers where department_id = r.department_id
      loop
        insert into public.notifications (recipient_id, kind, title, body, link, dedupe_key)
        values (v_admin, 'tache_en_retard', 'Tâche en retard : ' || r.title, 'Responsable : ' || coalesce((select first_name || ' ' || last_name from public.employees where id = r.assignee_id), 'non assignée'), '/taches/' || r.id, 'overdue:' || r.id)
        on conflict (recipient_id, dedupe_key) where dedupe_key is not null do nothing;
      end loop;
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

-- Notifications sur les congés
create or replace function public.leave_after_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_admin uuid;
begin
  if tg_op = 'INSERT' then
    for v_admin in select id from public.employees where role = 'admin' and status = 'actif' loop
      perform public.notify(v_admin, 'conge_en_attente', 'Demande de congé en attente', null, '/conges');
    end loop;
  elsif new.status is distinct from old.status and new.status in ('validee', 'refusee') then
    perform public.notify(new.employee_id, 'conge_' || new.status, 'Votre demande de congé a été ' || case when new.status = 'validee' then 'validée' else 'refusée' end, new.review_comment, '/conges');
  end if;
  return new;
end $$;
create trigger t_leave_after after insert or update on public.leave_requests for each row execute function public.leave_after_change();

-- Notification lors de l'ajout dans une équipe d'événement
create or replace function public.event_team_after_insert()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  ev public.events;
begin
  select * into ev from public.events where id = new.event_id;
  perform public.notify(new.employee_id, 'evenement_equipe', 'Vous êtes dans l''équipe : ' || ev.name, 'Le ' || to_char(ev.event_date, 'DD/MM/YYYY'), '/evenements/' || ev.id);
  return new;
end $$;
create trigger t_event_team_after after insert on public.event_team for each row execute function public.event_team_after_insert();

-- =====================================================================
-- Recherche globale
-- =====================================================================
create or replace function public.global_search(q text)
returns table (kind text, id uuid, title text, subtitle text, link text)
language sql stable security invoker set search_path = public as $$
  with term as (select '%' || replace(replace(trim(q), '%', ''), '_', '') || '%' as t)
  (select 'employe', e.id, trim(e.first_name || ' ' || e.last_name), coalesce(e.job_title, ''), '/equipe/' || e.id
     from public.employees e, term where (e.first_name || ' ' || e.last_name || ' ' || coalesce(e.job_title, '')) ilike term.t limit 8)
  union all
  (select 'tache', t.id, t.title, public.status_label(t.status), '/taches/' || t.id
     from public.tasks t, term where (t.title || ' ' || coalesce(t.description, '')) ilike term.t limit 8)
  union all
  (select 'evenement', ev.id, ev.name, coalesce(ev.client_name, '') || ' · ' || to_char(ev.event_date, 'DD/MM/YYYY'), '/evenements/' || ev.id
     from public.events ev, term where (ev.name || ' ' || coalesce(ev.client_name, '') || ' ' || coalesce(ev.address, '')) ilike term.t limit 8)
  union all
  (select 'departement', d.id, d.name, coalesce(d.description, ''), '/equipe?departement=' || d.id
     from public.departments d, term where d.name ilike term.t limit 5)
$$;

-- =====================================================================
-- Row Level Security
-- =====================================================================
alter table public.company_settings enable row level security;
alter table public.work_schedules enable row level security;
alter table public.departments enable row level security;
alter table public.employees enable row level security;
alter table public.employee_pins enable row level security;
alter table public.department_managers enable row level security;
alter table public.permissions enable row level security;
alter table public.role_permissions enable row level security;
alter table public.employee_permissions enable row level security;
alter table public.audit_log enable row level security;
alter table public.events enable row level security;
alter table public.event_team enable row level security;
alter table public.kiosk_devices enable row level security;
alter table public.time_punches enable row level security;
alter table public.attendance_days enable row level security;
alter table public.attendance_corrections enable row level security;
alter table public.leave_requests enable row level security;
alter table public.tasks enable row level security;
alter table public.task_collaborators enable row level security;
alter table public.task_comments enable row level security;
alter table public.task_attachments enable row level security;
alter table public.task_history enable row level security;
alter table public.notifications enable row level security;

-- Paramètres & référentiels : lecture pour tous les connectés, écriture direction
create policy settings_read on public.company_settings for select to authenticated using (true);
create policy settings_write on public.company_settings for update to authenticated using (public.has_perm('settings.manage'));

create policy schedules_read on public.work_schedules for select to authenticated using (true);
create policy schedules_write on public.work_schedules for all to authenticated using (public.has_perm('settings.manage')) with check (public.has_perm('settings.manage'));

create policy departments_read on public.departments for select to authenticated using (true);
create policy departments_write on public.departments for all to authenticated using (public.has_perm('settings.manage')) with check (public.has_perm('settings.manage'));

create policy dm_read on public.department_managers for select to authenticated using (true);
create policy dm_write on public.department_managers for all to authenticated using (public.has_perm('settings.manage')) with check (public.has_perm('settings.manage'));

create policy permissions_read on public.permissions for select to authenticated using (true);
create policy role_permissions_read on public.role_permissions for select to authenticated using (true);
create policy role_permissions_write on public.role_permissions for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy emp_perm_read on public.employee_permissions for select to authenticated
  using (employee_id = public.current_employee_id() or public.has_perm('employees.manage'));
create policy emp_perm_write on public.employee_permissions for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Employés : annuaire visible par tous les connectés ; écriture réservée.
-- Le rôle ne peut être modifié que par un administrateur (voir trigger ci-dessous).
create policy employees_read on public.employees for select to authenticated using (true);
create policy employees_insert on public.employees for insert to authenticated with check (public.has_perm('employees.manage'));
create policy employees_update on public.employees for update to authenticated using (public.has_perm('employees.manage')) with check (public.has_perm('employees.manage'));
create policy employees_delete on public.employees for delete to authenticated using (public.is_admin());

create or replace function public.employees_guard_role()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;  -- service / migrations
  if (tg_op = 'INSERT' and new.role = 'admin' or tg_op = 'UPDATE' and new.role is distinct from old.role) and not public.is_admin() then
    raise exception 'Seul un administrateur peut attribuer un rôle';
  end if;
  if tg_op = 'UPDATE' and new.user_id is distinct from old.user_id and not public.is_admin() then
    raise exception 'Seul un administrateur peut lier un compte';
  end if;
  return new;
end $$;
create trigger t_employees_guard before insert or update on public.employees for each row execute function public.employees_guard_role();

-- employee_pins : aucune policy → inaccessible via l'API (fonctions uniquement)

create policy audit_read on public.audit_log for select to authenticated using (public.has_perm('audit.view'));

-- Événements (socle)
create policy events_read on public.events for select to authenticated using (true);
create policy events_write on public.events for all to authenticated using (public.has_perm('events.manage')) with check (public.has_perm('events.manage'));
create policy event_team_read on public.event_team for select to authenticated using (true);
create policy event_team_write on public.event_team for all to authenticated using (public.has_perm('events.manage')) with check (public.has_perm('events.manage'));

-- Kiosques : gestion direction ; les jetons ne sont stockés qu'en empreinte
create policy kiosk_read on public.kiosk_devices for select to authenticated using (public.has_perm('settings.manage'));
create policy kiosk_insert on public.kiosk_devices for insert to authenticated with check (public.has_perm('settings.manage'));
create policy kiosk_update on public.kiosk_devices for update to authenticated using (public.has_perm('settings.manage'));
create policy kiosk_delete on public.kiosk_devices for delete to authenticated using (public.has_perm('settings.manage'));

-- Pointage : lecture seule (soi-même, responsables, direction). Aucune écriture directe.
create policy punches_read on public.time_punches for select to authenticated
  using (employee_id = public.current_employee_id() or public.has_perm('attendance.view_all') or public.manages_employee(employee_id));
create policy days_read on public.attendance_days for select to authenticated
  using (employee_id = public.current_employee_id() or public.has_perm('attendance.view_all') or public.manages_employee(employee_id));
create policy corrections_read on public.attendance_corrections for select to authenticated
  using (employee_id = public.current_employee_id() or public.has_perm('attendance.view_all') or public.manages_employee(employee_id));

-- Congés
create policy leave_read on public.leave_requests for select to authenticated
  using (employee_id = public.current_employee_id() or public.has_perm('leaves.manage') or public.has_perm('calendar.view_all') or public.manages_employee(employee_id));
create policy leave_insert on public.leave_requests for insert to authenticated
  with check ((employee_id = public.current_employee_id() and status = 'en_attente') or public.has_perm('leaves.manage'));
create policy leave_update on public.leave_requests for update to authenticated
  using (public.has_perm('leaves.manage') or (employee_id = public.current_employee_id() and status = 'en_attente'));

-- Tâches
create policy tasks_read on public.tasks for select to authenticated using (public.can_see_task(id));
create policy tasks_insert on public.tasks for insert to authenticated with check (
  public.has_perm('tasks.create') and created_by = public.current_employee_id()
  and (public.has_perm('tasks.manage') or department_id in (select public.managed_department_ids()) or assignee_id = public.current_employee_id() or public.has_perm('tasks.assign_any'))
);
create policy tasks_update on public.tasks for update to authenticated using (public.can_manage_task(id)) with check (public.can_manage_task(id));
create policy tasks_delete on public.tasks for delete to authenticated using (public.has_perm('tasks.manage') or created_by = public.current_employee_id());

create policy collab_read on public.task_collaborators for select to authenticated using (public.can_see_task(task_id));
create policy collab_write on public.task_collaborators for all to authenticated using (public.can_manage_task(task_id)) with check (public.can_manage_task(task_id));

create policy comments_read on public.task_comments for select to authenticated using (public.can_see_task(task_id));
create policy comments_insert on public.task_comments for insert to authenticated
  with check (author_id = public.current_employee_id() and public.can_see_task(task_id));

create policy attachments_read on public.task_attachments for select to authenticated using (public.can_see_task(task_id));
create policy attachments_insert on public.task_attachments for insert to authenticated
  with check (uploaded_by = public.current_employee_id() and public.can_see_task(task_id));
create policy attachments_delete on public.task_attachments for delete to authenticated
  using (uploaded_by = public.current_employee_id() or public.can_manage_task(task_id));

create policy history_read on public.task_history for select to authenticated using (public.can_see_task(task_id));

-- Notifications : chacun ne voit et ne marque que les siennes
create policy notif_read on public.notifications for select to authenticated using (recipient_id = public.current_employee_id());
create policy notif_update on public.notifications for update to authenticated using (recipient_id = public.current_employee_id());
create policy notif_delete on public.notifications for delete to authenticated using (recipient_id = public.current_employee_id());

-- Droits d'exécution : fonctions kiosque réservées au serveur (clé service)
revoke execute on function public.kiosk_punch(text, uuid, text, public.punch_kind, text) from public, anon, authenticated;
revoke execute on function public.kiosk_employees(text) from public, anon, authenticated;
revoke execute on function public.recompute_attendance_day(uuid, date) from public, anon, authenticated;
revoke execute on function public.notify_overdue_tasks() from public, anon, authenticated;
revoke execute on function public.notify(uuid, text, text, text, text, text) from public, anon, authenticated;
revoke execute on function public.log_action(text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.kiosk_punch(text, uuid, text, public.punch_kind, text) to service_role;
grant execute on function public.kiosk_employees(text) to service_role;
grant execute on function public.notify_overdue_tasks() to service_role;

-- ==================== 20261120000002_donnees_initiales.sql ====================
-- =====================================================================
-- BOHEMIA OS — Migration 2 : données de référence
-- Catalogue des permissions, droits par rôle, horaires, départements,
-- responsables. Tout est ensuite modifiable depuis l'interface.
-- =====================================================================

insert into public.permissions (key, label, module, sort_order) values
  ('dashboard.direction', 'Voir le tableau de bord direction', 'Dashboard', 10),
  ('employees.view', 'Voir les fiches complètes des employés', 'Équipe', 20),
  ('employees.manage', 'Créer et modifier les employés (PIN, photo, horaires)', 'Équipe', 21),
  ('attendance.view_all', 'Voir les présences de toute l''équipe', 'Pointage', 30),
  ('attendance.correct', 'Corriger les pointages et statuts (avec motif)', 'Pointage', 31),
  ('tasks.create', 'Créer des tâches', 'Tâches', 40),
  ('tasks.assign_any', 'Attribuer des tâches à n''importe quel employé', 'Tâches', 41),
  ('tasks.view_all', 'Voir toutes les tâches', 'Tâches', 42),
  ('tasks.manage', 'Modifier et supprimer toutes les tâches', 'Tâches', 43),
  ('tasks.validate', 'Valider les tâches soumises', 'Tâches', 44),
  ('events.manage', 'Créer et modifier les événements', 'Événements', 50),
  ('calendar.view_all', 'Voir le calendrier complet (congés, tâches de tous)', 'Calendrier', 60),
  ('leaves.manage', 'Valider les congés et absences', 'Congés', 70),
  ('settings.manage', 'Modifier les paramètres (départements, horaires, kiosques)', 'Paramètres', 80),
  ('audit.view', 'Consulter le journal des actions', 'Paramètres', 81);

-- Responsable de département : son équipe (le périmètre est limité à ses départements par la base)
insert into public.role_permissions (role, permission) values
  ('manager', 'employees.view'),
  ('manager', 'tasks.create'),
  ('manager', 'tasks.validate'),
  ('manager', 'calendar.view_all');
-- Employé : aucun droit étendu par défaut (ses données uniquement)
-- Administrateur / Direction : tous les droits (implicite)

insert into public.work_schedules (name, days, grace_minutes, is_default) values
  ('Bureau — Lun-Ven 9h-18h, Sam 9h-13h',
   '{"1":{"start":"09:00","end":"18:00"},"2":{"start":"09:00","end":"18:00"},"3":{"start":"09:00","end":"18:00"},"4":{"start":"09:00","end":"18:00"},"5":{"start":"09:00","end":"18:00"},"6":{"start":"09:00","end":"13:00"}}',
   10, true),
  ('Atelier & dépôt — Lun-Sam 8h30-17h30',
   '{"1":{"start":"08:30","end":"17:30"},"2":{"start":"08:30","end":"17:30"},"3":{"start":"08:30","end":"17:30"},"4":{"start":"08:30","end":"17:30"},"5":{"start":"08:30","end":"17:30"},"6":{"start":"08:30","end":"17:30"}}',
   10, false);

insert into public.departments (name, code, description, scope, color, sort_order) values
  ('Commercial & Clients', 'COM', 'Prospects, clients, devis, fiches événement et coordination',
   array['Prospects','Clients','Demandes','Appels','Rendez-vous','Devis','Suivi client','Commandes','Validation client','Fiches événement','Fiches techniques','Coordination'], '#B08D74', 10),
  ('Graphisme & Production visuelle', 'GRA', 'Graphisme, grands formats, impression, découpe et pose vinyle',
   array['Graphisme','Panneaux','Grands formats','Impression','Découpe','Vinyle','Pose vinyle','Fichiers de production','Préparation des fichiers','Suivi des productions','Contrôle qualité'], '#7E8A93', 20),
  ('OHMYBOX & Papeterie', 'OMB', 'Boxes, papeterie, personnalisation et conception des panneaux événementiels',
   array['OHMYBOX','Papeterie','Personnalisation','Produits','Commandes','Production','Préparation des boxes','Packaging','Stickers','Invitations','Articles personnalisés','Design des panneaux'], '#C2A48C', 30),
  ('Fleurs & Décoration', 'FLD', 'Compositions florales, structures, achats et stock floral',
   array['Fleurs','Compositions florales','Bouquets','Structures florales','Achats de fleurs','Préparation','Stock floral','Réception','Matériel de décoration'], '#8C9A7E', 40),
  ('Achats & Matériaux', 'ACH', 'MDF, forex, polypro, vinyle, consommables et fournisseurs',
   array['MDF','Forex','Polypro','Vinyle','Bois','Peinture','Colle','Consommables','Matériel de production','Fournisseurs','Demandes d''achat','Réception'], '#A39382', 50),
  ('Dépôt & Logistique', 'DEP', 'Stock, matériel, préparation, chargement, retours et inventaire',
   array['Stock','Matériel','Entrées','Sorties','Réservations','Préparation événement','Chargement','Déchargement','Retour','Inventaire','Casse','Perte','Réparation','Rangement'], '#8A7F72', 60),
  ('Transport', 'TRA', 'Véhicules, chauffeurs, trajets, gasoil et entretien',
   array['Véhicules','Chauffeurs','Trajets','Kilométrage','Gasoil','Dépenses','Entretien','Disponibilité','Livraisons','Installations','Retours'], '#6F7378', 70);

-- Responsables connus (sans compte de connexion pour l'instant : à compléter depuis l'interface)
with d as (select id, code from public.departments),
     s as (select id from public.work_schedules where is_default),
     a as (select id from public.work_schedules where name like 'Atelier%'),
     ins as (
       insert into public.employees (first_name, job_title, department_id, role, schedule_id) values
         ('Douae',    'Commerciale & chargée installation', (select id from d where code = 'COM'), 'manager', (select id from s)),
         ('Moustafa', 'Infographiste · machiniste', (select id from d where code = 'GRA'), 'manager', (select id from a)),
         ('Khaoula',  'Infographiste · machiniste', (select id from d where code = 'OMB'), 'manager', (select id from s)),
         ('Siham',    'Infographiste · machiniste', (select id from d where code = 'OMB'), 'manager', (select id from s)),
         ('Ayoub',    'Responsable Dépôt & Logistique', (select id from d where code = 'DEP'), 'manager', (select id from a)),
         ('Mohamed',  'Responsable Dépôt & Logistique', (select id from d where code = 'DEP'), 'manager', (select id from a))
       returning id, department_id
     )
insert into public.department_managers (department_id, employee_id)
select department_id, id from ins;

-- ==================== 20261120000003_stockage.sql ====================
-- =====================================================================
-- BOHEMIA OS — Migration 3 : stockage des fichiers (Supabase Storage)
-- avatars : photos des employés (lecture connectés, écriture gestion équipe)
-- task-files : pièces jointes des tâches (accès si la tâche est visible)
-- Chemin des pièces jointes : <task_id>/<horodatage>-<nom du fichier>
-- =====================================================================

insert into storage.buckets (id, name, public, file_size_limit)
values ('avatars', 'avatars', false, 5242880), ('task-files', 'task-files', false, 52428800)
on conflict (id) do nothing;

create policy "avatars lecture" on storage.objects for select to authenticated
  using (bucket_id = 'avatars');
create policy "avatars ecriture" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and public.has_perm('employees.manage'));
create policy "avatars maj" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and public.has_perm('employees.manage'));
create policy "avatars suppression" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and public.has_perm('employees.manage'));

create policy "taches lecture" on storage.objects for select to authenticated
  using (bucket_id = 'task-files' and public.can_see_task(((storage.foldername(name))[1])::uuid));
create policy "taches depot" on storage.objects for insert to authenticated
  with check (bucket_id = 'task-files' and public.can_see_task(((storage.foldername(name))[1])::uuid));
create policy "taches suppression" on storage.objects for delete to authenticated
  using (bucket_id = 'task-files' and public.can_manage_task(((storage.foldername(name))[1])::uuid));

-- ==================== 20261120000004_automatisations.sql ====================
-- =====================================================================
-- BOHEMIA OS — Migration 4 : tâches planifiées (pg_cron)
-- Alerte des tâches en retard toutes les 15 minutes.
-- Si pg_cron n'est pas disponible, la migration continue sans erreur :
-- activez l'extension « pg_cron » dans Supabase (Database > Extensions) puis relancez ce bloc.
-- =====================================================================
do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('bohemia-taches-en-retard', '*/15 * * * *', 'select public.notify_overdue_tasks()');
exception when others then
  raise notice 'pg_cron indisponible : alerte des tâches en retard non planifiée (%).', sqlerrm;
end $$;

-- ==================== 20261120000005_finances_conges.sql ====================
-- =====================================================================
-- BOHEMIA OS — Migration 5
-- 1) Finances des événements confidentielles : budget, devis, paiement
--    visibles uniquement avec la permission finance.view
--    (Direction + commerciale Douae par défaut).
-- 2) Module Congés & absences : règles d'annulation, notifications aux
--    responsables, historique.
-- =====================================================================

insert into public.permissions (key, label, module, sort_order) values
  ('finance.view', 'Voir et modifier les montants (budgets, devis, paiements)', 'Finances', 55);

-- Table séparée : la sécurité s'applique à la ligne entière, impossible à contourner par l'API
create table public.event_finances (
  event_id uuid primary key references public.events (id) on delete cascade,
  budget_mad numeric(12, 2),
  quote_mad numeric(12, 2),
  paid_mad numeric(12, 2),
  payment_status text not null default 'non_paye' check (payment_status in ('non_paye', 'acompte', 'paye')),
  notes text,
  updated_at timestamptz not null default now()
);
insert into public.event_finances (event_id, budget_mad)
select id, budget_mad from public.events where budget_mad is not null;
alter table public.events drop column budget_mad;

alter table public.event_finances enable row level security;
create policy finances_all on public.event_finances for all to authenticated
  using (public.has_perm('finance.view')) with check (public.has_perm('finance.view'));
create trigger t_touch before update on public.event_finances for each row execute function public.touch_updated_at();
create trigger t_audit after insert or update or delete on public.event_finances for each row execute function public.audit_trigger();

-- La commerciale (Douae) voit les montants
insert into public.employee_permissions (employee_id, permission, granted)
select id, 'finance.view', true from public.employees where first_name = 'Douae'
on conflict do nothing;

-- Congés : un employé peut créer ou annuler sa propre demande en attente, jamais la valider
drop policy if exists leave_update on public.leave_requests;
create policy leave_update on public.leave_requests for update to authenticated
  using (public.has_perm('leaves.manage') or (employee_id = public.current_employee_id() and status = 'en_attente'))
  with check (public.has_perm('leaves.manage') or (employee_id = public.current_employee_id() and status in ('en_attente', 'annulee')));

-- Validation / refus : uniquement via cette fonction (auteur, date, commentaire tracés)
create or replace function public.review_leave(p_leave uuid, p_status public.leave_status, p_comment text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('leaves.manage') then raise exception 'Permission refusée'; end if;
  if p_status not in ('validee', 'refusee') then raise exception 'Statut invalide'; end if;
  if p_status = 'refusee' and coalesce(trim(p_comment), '') = '' then raise exception 'Indiquez le motif du refus'; end if;
  update public.leave_requests set status = p_status, reviewed_by = public.current_employee_id(), reviewed_at = now(), review_comment = p_comment
  where id = p_leave;
end $$;

-- Notifications : direction + personnes autorisées à valider + responsables du département
create or replace function public.leave_after_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_to uuid;
  v_name text;
begin
  select trim(first_name || ' ' || last_name) into v_name from public.employees where id = new.employee_id;
  if tg_op = 'INSERT' and new.status = 'en_attente' then
    for v_to in
      select e.id from public.employees e where e.status = 'actif' and (e.role = 'admin'
        or exists (select 1 from public.employee_permissions ep where ep.employee_id = e.id and ep.permission = 'leaves.manage' and ep.granted))
      union
      select dm.employee_id from public.department_managers dm join public.employees x on x.id = new.employee_id where dm.department_id = x.department_id
    loop
      perform public.notify(v_to, 'conge_en_attente', 'Demande de congé : ' || v_name,
        to_char(new.start_date, 'DD/MM') || ' → ' || to_char(new.end_date, 'DD/MM/YYYY'), '/conges?vue=validation');
    end loop;
  elsif tg_op = 'UPDATE' and new.status is distinct from old.status and new.status in ('validee', 'refusee') then
    perform public.notify(new.employee_id, 'conge_' || new.status,
      'Votre demande du ' || to_char(new.start_date, 'DD/MM') || ' a été ' || case when new.status = 'validee' then 'validée' else 'refusée' end,
      new.review_comment, '/conges');
  end if;
  return new;
end $$;

-- Couleurs plus vives (mais douces) pour distinguer les départements partout dans l'interface
update public.departments d set color = c.color
from (values ('COM', '#C9707E'), ('GRA', '#5E86A6'), ('OMB', '#C9963A'), ('FLD', '#6E8A58'),
             ('ACH', '#8E6FB0'), ('DEP', '#C46A47'), ('TRA', '#4F9585')) as c(code, color)
where d.code = c.code;

-- ==================== 20261126000006_depot_stock.sql ====================
-- =====================================================================
-- BOHEMIA OS — Migration 6 : Dépôt & Stock
-- Inventaire avec photos et état, matériel réservé par événement,
-- sortie / chargement (photo) / retour avec état, réparations et rebut.
--
-- Principe des quantités : chaque article a 3 compteurs
--   qty_good   : en bon état, utilisable
--   qty_repair : à réparer (crée une tâche pour le dépôt)
--   qty_broken : cassé, à trier / jeter
-- Le disponible pour une date = qty_good − ce qui est réservé sur les
-- événements qui se chevauchent (de la livraison au démontage).
-- Toutes les écritures de mouvements passent par des fonctions contrôlées.
-- =====================================================================

insert into public.permissions (key, label, module, sort_order) values
  ('stock.manage', 'Gérer l''inventaire (ajouter, modifier, réparer, jeter)', 'Dépôt & Stock', 90),
  ('stock.move', 'Préparer, charger et enregistrer les retours de matériel', 'Dépôt & Stock', 91);

insert into public.role_permissions (role, permission) values ('manager', 'stock.move') on conflict do nothing;

-- Le dépôt et le transport gèrent les mouvements, le dépôt gère l'inventaire
insert into public.employee_permissions (employee_id, permission, granted)
select e.id, p.perm, true
from public.employees e join public.departments d on d.id = e.department_id
cross join (values ('stock.move'), ('stock.manage')) as p(perm)
where d.code = 'DEP' or (d.code = 'TRA' and p.perm = 'stock.move')
on conflict do nothing;

-- ---------------------------------------------------------------------
-- Catalogue
-- ---------------------------------------------------------------------
create type public.stock_move_kind as enum ('entree', 'sortie', 'retour', 'reparation', 'rebut', 'ajustement');
create type public.event_item_status as enum ('reserve', 'prepare', 'charge', 'retourne');

create table public.stock_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  icon text not null default 'box',
  color text not null default 'sand',
  sort_order int not null default 100
);

create table public.stock_items (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  category_id uuid references public.stock_categories (id) on delete set null,
  themes text[] not null default '{}',          -- ex. {Bohème, Ramadan, Baby}
  unit text not null default 'pièce',
  qty_good int not null default 0 check (qty_good >= 0),
  qty_repair int not null default 0 check (qty_repair >= 0),
  qty_broken int not null default 0 check (qty_broken >= 0),
  location text,                                -- ex. Dépôt allée B, étagère 3
  dimensions text,
  color text,
  photo_path text,
  notes text,
  is_active boolean not null default true,
  created_by uuid references public.employees (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index stock_items_category_idx on public.stock_items (category_id);
create index stock_items_themes_idx on public.stock_items using gin (themes);

-- Matériel prévu pour un événement
create table public.event_items (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  item_id uuid not null references public.stock_items (id) on delete restrict,
  qty int not null check (qty > 0),
  note text,
  status public.event_item_status not null default 'reserve',
  prepared_by uuid references public.employees (id) on delete set null,
  prepared_at timestamptz,
  loaded_by uuid references public.employees (id) on delete set null,
  loaded_at timestamptz,
  loaded_photo_path text,
  returned_by uuid references public.employees (id) on delete set null,
  returned_at timestamptz,
  qty_returned_good int,
  qty_returned_repair int,
  qty_returned_broken int,
  qty_missing int,
  return_note text,
  return_photo_path text,
  created_by uuid references public.employees (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (event_id, item_id)
);
create index event_items_item_idx on public.event_items (item_id);

-- Journal des mouvements (jamais modifié)
create table public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.stock_items (id) on delete cascade,
  event_id uuid references public.events (id) on delete set null,
  kind public.stock_move_kind not null,
  qty int not null,
  detail text,
  photo_path text,
  by_employee uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now()
);
create index stock_movements_item_idx on public.stock_movements (item_id, created_at desc);

create trigger t_touch before update on public.stock_items for each row execute function public.touch_updated_at();
create trigger t_audit after insert or update or delete on public.stock_items for each row execute function public.audit_trigger();
create trigger t_audit after insert or update or delete on public.event_items for each row execute function public.audit_trigger();

-- ---------------------------------------------------------------------
-- Disponibilité
-- ---------------------------------------------------------------------
-- Période d'occupation d'un événement : de la livraison (ou la veille) au démontage (ou le lendemain)
create or replace function public.event_span(p_event uuid, out d_from date, out d_to date)
language sql stable security definer set search_path = public as $$
  select coalesce((delivery_at at time zone 'Africa/Casablanca')::date, event_date - 1),
         coalesce((teardown_at at time zone 'Africa/Casablanca')::date, event_date + 1)
  from public.events where id = p_event
$$;

-- Quantité disponible pour un événement (ce qu'il a déjà réservé lui-même n'est pas compté)
create or replace function public.stock_available(p_item uuid, p_event uuid)
returns int language sql stable security definer set search_path = public as $$
  with span as (select * from public.event_span(p_event))
  select greatest(0, i.qty_good - coalesce((
    select sum(ei.qty) from public.event_items ei
    join public.events e on e.id = ei.event_id
    cross join span
    cross join lateral public.event_span(e.id) o
    where ei.item_id = p_item and ei.event_id <> p_event and ei.status <> 'retourne' and e.status <> 'annule'
      and o.d_from <= span.d_to and o.d_to >= span.d_from
  ), 0))::int
  from public.stock_items i where i.id = p_item
$$;

-- ---------------------------------------------------------------------
-- Actions (fonctions contrôlées)
-- ---------------------------------------------------------------------
create or replace function public.can_move_stock()
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_perm('stock.move') or public.has_perm('stock.manage') or public.has_perm('events.manage')
$$;

-- Réserver (ou changer la quantité) d'un article pour un événement
create or replace function public.stock_reserve(p_event uuid, p_item uuid, p_qty int, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_avail int;
  v_name text;
begin
  if not public.can_move_stock() then raise exception 'Permission refusée'; end if;
  if p_qty is null or p_qty < 0 then raise exception 'Quantité invalide'; end if;
  if p_qty = 0 then
    delete from public.event_items where event_id = p_event and item_id = p_item and status = 'reserve';
    return;
  end if;
  if exists (select 1 from public.event_items where event_id = p_event and item_id = p_item and status <> 'reserve') then
    raise exception 'Ce matériel est déjà préparé ou chargé : modifiez-le au dépôt';
  end if;
  v_avail := public.stock_available(p_item, p_event);
  if p_qty > v_avail then
    select name into v_name from public.stock_items where id = p_item;
    raise exception 'Pas assez de « % » disponible à ces dates : % disponible(s)', v_name, v_avail;
  end if;
  insert into public.event_items (event_id, item_id, qty, note, created_by)
  values (p_event, p_item, p_qty, p_note, public.current_employee_id())
  on conflict (event_id, item_id) do update set qty = excluded.qty, note = coalesce(excluded.note, public.event_items.note);
end $$;

-- Marquer préparé (posé au quai) ou chargé dans la voiture (avec photo)
create or replace function public.stock_set_step(p_line uuid, p_step public.event_item_status, p_photo text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  l public.event_items;
begin
  if not public.can_move_stock() then raise exception 'Permission refusée'; end if;
  select * into l from public.event_items where id = p_line for update;
  if l.id is null then raise exception 'Ligne introuvable'; end if;
  if l.status = 'retourne' then raise exception 'Matériel déjà revenu'; end if;
  if p_step = 'prepare' then
    update public.event_items set status = 'prepare', prepared_by = public.current_employee_id(), prepared_at = now() where id = p_line;
  elsif p_step = 'charge' then
    update public.event_items set status = 'charge', loaded_by = public.current_employee_id(), loaded_at = now(),
      loaded_photo_path = coalesce(p_photo, loaded_photo_path) where id = p_line;
    if l.status <> 'charge' then
      insert into public.stock_movements (item_id, event_id, kind, qty, detail, photo_path)
      values (l.item_id, l.event_id, 'sortie', l.qty, 'Chargé pour l''événement', p_photo);
    end if;
  elsif p_step = 'reserve' then
    if l.status = 'charge' then raise exception 'Déjà chargé : enregistrez le retour'; end if;
    update public.event_items set status = 'reserve', prepared_by = null, prepared_at = null where id = p_line;
  else
    raise exception 'Étape invalide';
  end if;
end $$;

-- Retour au dépôt : on compte ce qui revient en bon état, à réparer, cassé, manquant
create or replace function public.stock_return(p_line uuid, p_good int, p_repair int, p_broken int, p_missing int,
  p_note text default null, p_photo text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  l public.event_items;
  v_item public.stock_items;
  v_event text;
  v_dep uuid;
  v_to uuid;
  v_off int;
begin
  if not public.can_move_stock() then raise exception 'Permission refusée'; end if;
  select * into l from public.event_items where id = p_line for update;
  if l.id is null then raise exception 'Ligne introuvable'; end if;
  if l.status = 'retourne' then raise exception 'Retour déjà enregistré'; end if;
  p_good := coalesce(p_good, 0); p_repair := coalesce(p_repair, 0); p_broken := coalesce(p_broken, 0); p_missing := coalesce(p_missing, 0);
  if least(p_good, p_repair, p_broken, p_missing) < 0 then raise exception 'Quantités invalides'; end if;
  if p_good + p_repair + p_broken + p_missing <> l.qty then
    raise exception 'Le total (%) doit être égal à la quantité sortie (%)', p_good + p_repair + p_broken + p_missing, l.qty;
  end if;
  if (p_repair + p_broken + p_missing) > 0 and coalesce(trim(p_note), '') = '' and p_photo is null then
    raise exception 'Ajoutez une photo ou un mot pour expliquer les dégâts';
  end if;

  select * into v_item from public.stock_items where id = l.item_id for update;
  v_off := p_repair + p_broken + p_missing;
  update public.stock_items set qty_good = greatest(0, qty_good - v_off), qty_repair = qty_repair + p_repair, qty_broken = qty_broken + p_broken
  where id = l.item_id;
  update public.event_items set status = 'retourne', returned_by = public.current_employee_id(), returned_at = now(),
    qty_returned_good = p_good, qty_returned_repair = p_repair, qty_returned_broken = p_broken, qty_missing = p_missing,
    return_note = p_note, return_photo_path = p_photo
  where id = p_line;
  insert into public.stock_movements (item_id, event_id, kind, qty, detail, photo_path)
  values (l.item_id, l.event_id, 'retour', l.qty,
    format('Bon état %s · à réparer %s · cassé %s · manquant %s%s', p_good, p_repair, p_broken, p_missing, coalesce(' — ' || p_note, '')), p_photo);

  -- Tâche automatique pour le dépôt
  if p_repair > 0 or p_broken > 0 or p_missing > 0 then
    select name into v_event from public.events where id = l.event_id;
    select id into v_dep from public.departments where code = 'DEP';
    select employee_id into v_to from public.department_managers where department_id = v_dep order by employee_id limit 1;
    if p_repair > 0 then
      insert into public.tasks (title, description, assignee_id, department_id, priority, planned_date, due_date, requires_validation, created_by)
      values (format('Réparer : %s (%s)', v_item.name, p_repair), format('Revenu abîmé de « %s ». %s', v_event, coalesce(p_note, '')),
        v_to, v_dep, 'normale', public.local_today() + 1, public.local_today() + 7, false, public.current_employee_id());
    end if;
    if p_broken > 0 then
      insert into public.tasks (title, description, assignee_id, department_id, priority, planned_date, due_date, requires_validation, created_by)
      values (format('Trier ou jeter : %s (%s cassé%s)', v_item.name, p_broken, case when p_broken > 1 then 's' else '' end), format('Revenu cassé de « %s ». %s', v_event, coalesce(p_note, '')),
        v_to, v_dep, 'basse', public.local_today() + 1, public.local_today() + 7, false, public.current_employee_id());
    end if;
    -- Manquant : la direction est prévenue
    if p_missing > 0 then
      for v_to in select id from public.employees where role = 'admin' and status = 'actif' loop
        perform public.notify(v_to, 'stock_manquant', format('Matériel manquant : %s × %s', p_missing, v_item.name),
          format('Au retour de « %s »', v_event), '/stock/' || l.item_id);
      end loop;
    end if;
  end if;
end $$;

-- Réparation terminée : retour en bon état
create or replace function public.stock_repaired(p_item uuid, p_qty int, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.can_move_stock() then raise exception 'Permission refusée'; end if;
  if p_qty is null or p_qty <= 0 then raise exception 'Quantité invalide'; end if;
  update public.stock_items set qty_repair = qty_repair - p_qty, qty_good = qty_good + p_qty where id = p_item and qty_repair >= p_qty;
  if not found then raise exception 'Pas autant d''articles à réparer'; end if;
  insert into public.stock_movements (item_id, kind, qty, detail) values (p_item, 'reparation', p_qty, coalesce(p_note, 'Réparé'));
end $$;

-- Jeter (cassés ou à réparer devenus irrécupérables)
create or replace function public.stock_discard(p_item uuid, p_qty int, p_from text, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('stock.manage') then raise exception 'Permission refusée'; end if;
  if p_qty is null or p_qty <= 0 then raise exception 'Quantité invalide'; end if;
  if p_from = 'broken' then
    update public.stock_items set qty_broken = qty_broken - p_qty where id = p_item and qty_broken >= p_qty;
  elsif p_from = 'repair' then
    update public.stock_items set qty_repair = qty_repair - p_qty where id = p_item and qty_repair >= p_qty;
  elsif p_from = 'good' then
    update public.stock_items set qty_good = qty_good - p_qty where id = p_item and qty_good >= p_qty;
  else
    raise exception 'Origine invalide';
  end if;
  if not found then raise exception 'Quantité supérieure au stock'; end if;
  insert into public.stock_movements (item_id, kind, qty, detail) values (p_item, 'rebut', p_qty, coalesce(p_note, 'Jeté'));
end $$;

-- Signaler un dégât au dépôt (hors événement)
create or replace function public.stock_flag(p_item uuid, p_qty int, p_to text, p_note text, p_photo text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.can_move_stock() then raise exception 'Permission refusée'; end if;
  if p_qty is null or p_qty <= 0 then raise exception 'Quantité invalide'; end if;
  if p_to = 'repair' then
    update public.stock_items set qty_good = qty_good - p_qty, qty_repair = qty_repair + p_qty where id = p_item and qty_good >= p_qty;
  elsif p_to = 'broken' then
    update public.stock_items set qty_good = qty_good - p_qty, qty_broken = qty_broken + p_qty where id = p_item and qty_good >= p_qty;
  else
    raise exception 'Destination invalide';
  end if;
  if not found then raise exception 'Pas autant d''articles en bon état'; end if;
  insert into public.stock_movements (item_id, kind, qty, detail, photo_path)
  values (p_item, 'ajustement', p_qty, case when p_to = 'repair' then 'Signalé à réparer' else 'Signalé cassé' end || coalesce(' — ' || p_note, ''), p_photo);
end $$;

-- Entrée en stock (achat, fabrication) ou correction d'inventaire
create or replace function public.stock_adjust(p_item uuid, p_delta int, p_note text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('stock.manage') then raise exception 'Permission refusée'; end if;
  if p_delta is null or p_delta = 0 then raise exception 'Quantité invalide'; end if;
  update public.stock_items set qty_good = qty_good + p_delta where id = p_item and qty_good + p_delta >= 0;
  if not found then raise exception 'Le stock ne peut pas devenir négatif'; end if;
  insert into public.stock_movements (item_id, kind, qty, detail)
  values (p_item, case when p_delta > 0 then 'entree' else 'ajustement' end::public.stock_move_kind, p_delta, coalesce(p_note, 'Inventaire'));
end $$;

-- ---------------------------------------------------------------------
-- Sécurité
-- ---------------------------------------------------------------------
alter table public.stock_categories enable row level security;
alter table public.stock_items enable row level security;
alter table public.event_items enable row level security;
alter table public.stock_movements enable row level security;

create policy cat_read on public.stock_categories for select to authenticated using (true);
create policy cat_write on public.stock_categories for all to authenticated
  using (public.has_perm('stock.manage')) with check (public.has_perm('stock.manage'));

create policy items_read on public.stock_items for select to authenticated using (true);
create policy items_insert on public.stock_items for insert to authenticated with check (public.has_perm('stock.manage'));
-- Les quantités ne bougent que par les fonctions ci-dessus (trigger de garde)
create policy items_update on public.stock_items for update to authenticated
  using (public.has_perm('stock.manage')) with check (public.has_perm('stock.manage'));

create policy evitems_read on public.event_items for select to authenticated using (true);
create policy moves_read on public.stock_movements for select to authenticated using (true);
-- Aucune écriture directe sur event_items / stock_movements : uniquement via les fonctions

create or replace function public.stock_items_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  -- Appel direct par l'API (rôle authenticated) : on interdit de toucher aux compteurs à la main
  if current_user = 'authenticated' and (new.qty_good, new.qty_repair, new.qty_broken) is distinct from (old.qty_good, old.qty_repair, old.qty_broken) then
    raise exception 'Les quantités se modifient par une entrée, une réparation ou un retour (traçabilité)';
  end if;
  return new;
end $$;
create trigger t_guard before update on public.stock_items for each row execute function public.stock_items_guard();

revoke execute on function public.event_span(uuid) from public, anon;
revoke execute on function public.stock_available(uuid, uuid) from public, anon;
revoke execute on function public.stock_reserve(uuid, uuid, int, text) from public, anon;
revoke execute on function public.stock_set_step(uuid, public.event_item_status, text) from public, anon;
revoke execute on function public.stock_return(uuid, int, int, int, int, text, text) from public, anon;
revoke execute on function public.stock_repaired(uuid, int, text) from public, anon;
revoke execute on function public.stock_discard(uuid, int, text, text) from public, anon;
revoke execute on function public.stock_flag(uuid, int, text, text, text) from public, anon;
revoke execute on function public.stock_adjust(uuid, int, text) from public, anon;
grant execute on function public.stock_available(uuid, uuid) to authenticated;
grant execute on function public.stock_reserve(uuid, uuid, int, text) to authenticated;
grant execute on function public.stock_set_step(uuid, public.event_item_status, text) to authenticated;
grant execute on function public.stock_return(uuid, int, int, int, int, text, text) to authenticated;
grant execute on function public.stock_repaired(uuid, int, text) to authenticated;
grant execute on function public.stock_discard(uuid, int, text, text) to authenticated;
grant execute on function public.stock_flag(uuid, int, text, text, text) to authenticated;
grant execute on function public.stock_adjust(uuid, int, text) to authenticated;
-- les droits réels sont vérifiés à l'intérieur de chaque fonction

-- ---------------------------------------------------------------------
-- Photos
-- items/<item_id>/<fichier>  ·  events/<event_id>/<fichier>
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('stock-photos', 'stock-photos', false, 15728640)
on conflict (id) do nothing;

create policy "stock lecture" on storage.objects for select to authenticated
  using (bucket_id = 'stock-photos');
create policy "stock depot" on storage.objects for insert to authenticated
  with check (bucket_id = 'stock-photos' and public.can_move_stock());
create policy "stock suppression" on storage.objects for delete to authenticated
  using (bucket_id = 'stock-photos' and public.has_perm('stock.manage'));

-- ---------------------------------------------------------------------
-- Catégories de départ (modifiables)
-- ---------------------------------------------------------------------
insert into public.stock_categories (name, icon, color, sort_order) values
  ('Panneaux & estrades', 'panel', 'clay', 10),
  ('Tables & mobilier', 'table', 'ochre', 20),
  ('Figurines polypro', 'shapes', 'plum', 30),
  ('Structures & métal', 'frame', 'mist', 40),
  ('Bois & MDF', 'trees', 'sand', 50),
  ('Tissus & nappes', 'fabric', 'rose', 60),
  ('Vases & contenants', 'vase', 'teal', 70),
  ('Décoration', 'sparkles', 'rose', 80),
  ('Ballons', 'balloon', 'plum', 90),
  ('Lumières', 'light', 'ochre', 100),
  ('Câbles & rallonges', 'cable', 'mist', 110),
  ('Outillage & machines', 'tool', 'neutral', 120),
  ('Papeterie & OHMYBOX', 'gift', 'sage', 130);

-- ==================== 20261126000007_taches_automatiques.sql ====================
-- =====================================================================
-- BOHEMIA OS — Migration 7 : tâches automatiques
-- 1. Modèles de tâches par type d'événement : à la saisie (ou confirmation)
--    d'un événement, chacun reçoit sa tâche avec sa date limite.
--    Si la date de l'événement change, les dates des tâches non commencées suivent.
-- 2. Tâches de la semaine hors événements (ranger, réparer, jeter…),
--    créées chaque lundi.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Modèles de tâches d'événement
-- ---------------------------------------------------------------------
create table public.task_templates (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) > 0),
  description text,
  expected_result text,
  department_id uuid references public.departments (id) on delete set null,
  assignee_id uuid references public.employees (id) on delete set null,   -- vide = responsable du département
  event_types public.event_type[] not null default '{}',                  -- vide = tous les types
  offset_days int not null default -1,                                    -- jours par rapport au jour J (négatif = avant)
  due_time time,
  priority public.task_priority not null default 'normale',
  requires_validation boolean not null default false,
  step text not null default 'production',                                -- regroupement sur la fiche technique
  sort_order int not null default 100,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.tasks add column template_id uuid references public.task_templates (id) on delete set null;
alter table public.tasks add column auto_generated boolean not null default false;
create unique index tasks_event_template_uq on public.tasks (event_id, template_id) where template_id is not null and event_id is not null;

create trigger t_touch before update on public.task_templates for each row execute function public.touch_updated_at();
create trigger t_audit after insert or update or delete on public.task_templates for each row execute function public.audit_trigger();

-- Personne par défaut d'un département : son responsable, sinon le premier employé actif du département
create or replace function public.department_lead(p_department uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select coalesce(
    (select dm.employee_id from public.department_managers dm
     join public.employees e on e.id = dm.employee_id and e.status = 'actif'
     where dm.department_id = p_department order by e.first_name limit 1),
    (select e.id from public.employees e where e.department_id = p_department and e.status = 'actif' order by e.first_name limit 1))
$$;

-- Crée les tâches manquantes d'un événement à partir des modèles. Renvoie le nombre créé.
create or replace function public.generate_event_tasks(p_event uuid)
returns int language plpgsql security definer set search_path = public as $$
declare
  e public.events;
  t public.task_templates;
  v_due date;
  v_n int := 0;
  v_today date := public.local_today();
begin
  if auth.uid() is not null and not (public.has_perm('events.manage') or public.has_perm('tasks.create')) then raise exception 'Permission refusée'; end if;
  select * into e from public.events where id = p_event;
  if e.id is null or e.status in ('prospect', 'annule', 'realise', 'cloture') then return 0; end if;
  for t in
    select * from public.task_templates
    where is_active and (cardinality(event_types) = 0 or e.event_type = any (event_types))
    order by sort_order
  loop
    v_due := e.event_date + t.offset_days;
    -- Événement saisi tard : la tâche est pour aujourd'hui, en priorité haute
    insert into public.tasks (title, description, expected_result, assignee_id, department_id, event_id, priority,
      planned_date, due_date, due_time, requires_validation, created_by, template_id, auto_generated)
    values (t.title, t.description, t.expected_result,
      coalesce(t.assignee_id, public.department_lead(t.department_id)), t.department_id, e.id,
      case when v_due < v_today and t.priority in ('normale', 'basse') then 'haute' else t.priority end,
      greatest(v_due, v_today), greatest(v_due, v_today), t.due_time, t.requires_validation,
      coalesce(public.current_employee_id(), e.created_by), t.id, true)
    on conflict (event_id, template_id) where template_id is not null and event_id is not null do nothing;
    if found then v_n := v_n + 1; end if;
  end loop;
  return v_n;
end $$;

-- Saisie, confirmation ou changement de date d'un événement
create or replace function public.events_auto_tasks()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_shift int;
begin
  if tg_op = 'INSERT' then
    perform public.generate_event_tasks(new.id);
  elsif new.status is distinct from old.status and old.status = 'prospect' then
    perform public.generate_event_tasks(new.id);
  end if;
  if tg_op = 'UPDATE' and new.event_date is distinct from old.event_date then
    v_shift := new.event_date - old.event_date;
    update public.tasks set
      due_date = greatest(due_date + v_shift, public.local_today()),
      planned_date = greatest(coalesce(planned_date, due_date) + v_shift, public.local_today())
    where event_id = new.id and auto_generated and status in ('a_faire', 'en_attente');
  end if;
  if tg_op = 'UPDATE' and new.status = 'annule' and old.status <> 'annule' then
    update public.tasks set status = 'termine', completed_at = now(), blocked_reason = 'Événement annulé'
    where event_id = new.id and auto_generated and status in ('a_faire', 'en_attente');
  end if;
  return new;
end $$;
create trigger t_auto_tasks after insert or update of status, event_date on public.events
  for each row execute function public.events_auto_tasks();

-- ---------------------------------------------------------------------
-- Tâches de la semaine (hors événements)
-- ---------------------------------------------------------------------
create table public.recurring_tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) > 0),
  description text,
  department_id uuid references public.departments (id) on delete set null,
  assignee_id uuid references public.employees (id) on delete set null,   -- vide = responsable du département
  weekday int not null check (weekday between 1 and 7),                   -- 1 = lundi
  due_time time,
  priority public.task_priority not null default 'normale',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.tasks add column recurring_id uuid references public.recurring_tasks (id) on delete set null;
create unique index tasks_recurring_day_uq on public.tasks (recurring_id, planned_date) where recurring_id is not null;
create trigger t_touch before update on public.recurring_tasks for each row execute function public.touch_updated_at();
create trigger t_audit after insert or update or delete on public.recurring_tasks for each row execute function public.audit_trigger();

-- Crée les tâches de la semaine qui commence le lundi p_week_start (idempotent)
create or replace function public.generate_week_tasks(p_week_start date default null)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_start date := coalesce(p_week_start, date_trunc('week', public.local_today())::date);
  r public.recurring_tasks;
  v_day date;
  v_n int := 0;
begin
  if auth.uid() is not null and not (public.has_perm('tasks.create') or public.is_admin()) then raise exception 'Permission refusée'; end if;
  for r in select * from public.recurring_tasks where is_active loop
    v_day := v_start + (r.weekday - 1);
    insert into public.tasks (title, description, assignee_id, department_id, priority, planned_date, due_date, due_time,
      requires_validation, created_by, recurring_id, auto_generated)
    values (r.title, r.description, coalesce(r.assignee_id, public.department_lead(r.department_id)), r.department_id, r.priority,
      v_day, v_day, r.due_time, false, public.current_employee_id(), r.id, true)
    on conflict (recurring_id, planned_date) where recurring_id is not null do nothing;
    if found then v_n := v_n + 1; end if;
  end loop;
  return v_n;
end $$;

-- ---------------------------------------------------------------------
-- Sécurité
-- ---------------------------------------------------------------------
alter table public.task_templates enable row level security;
alter table public.recurring_tasks enable row level security;
create policy tpl_read on public.task_templates for select to authenticated using (true);
create policy tpl_write on public.task_templates for all to authenticated
  using (public.has_perm('settings.manage')) with check (public.has_perm('settings.manage'));
create policy rec_read on public.recurring_tasks for select to authenticated using (true);
create policy rec_write on public.recurring_tasks for all to authenticated
  using (public.has_perm('settings.manage')) with check (public.has_perm('settings.manage'));

revoke execute on function public.generate_event_tasks(uuid) from public, anon;
grant execute on function public.generate_event_tasks(uuid) to authenticated;
revoke execute on function public.generate_week_tasks(date) from public, anon;
grant execute on function public.generate_week_tasks(date) to authenticated, service_role;

-- Chaque lundi à 6 h (heure du Maroc ≈ UTC+1) : tâches de la semaine
do $$
begin
  perform cron.schedule('bohemia-taches-semaine', '0 5 * * 1', 'select public.generate_week_tasks()');
exception when others then
  raise notice 'pg_cron indisponible : tâches de la semaine à générer depuis le planning (%).', sqlerrm;
end $$;

-- ---------------------------------------------------------------------
-- Modèles de départ (modifiables dans Paramètres > Tâches automatiques)
-- J = jour de l'événement. Les types : mariage, anniversaire, baby_shower,
-- bapteme, corporate, ramadan, stand, ohmybox, autre.
-- ---------------------------------------------------------------------
with d as (select id, code from public.departments)
insert into public.task_templates (title, description, department_id, event_types, offset_days, due_time, priority, requires_validation, step, sort_order)
select t.title, t.descr, d.id, t.types::public.event_type[], t.off, t.tm::time, t.prio::public.task_priority, t.val, t.step, t.so
from (values
  ('Envoyer le devis, le contrat et la facture d''acompte', 'Vérifier les montants, faire signer le contrat, encaisser l''acompte.', 'COM', '{}', -30, null, 'haute', false, 'commercial', 10),
  ('Compléter la fiche de l''événement', 'Horaires de livraison, installation, démontage, adresse exacte, contact sur place.', 'COM', '{}', -21, null, 'haute', false, 'commercial', 20),
  ('Concevoir la décoration et les panneaux', 'Moodboard, plan d''implantation, maquettes des panneaux selon le thème.', 'OMB', '{mariage,anniversaire,baby_shower,bapteme,corporate,ramadan,stand,autre}', -18, null, 'haute', true, 'conception', 30),
  ('Faire valider la déco par la cliente', 'Envoyer la conception, noter les retours. Rien n''est imprimé avant la validation.', 'COM', '{mariage,anniversaire,baby_shower,bapteme,corporate,ramadan,stand,autre}', -14, null, 'urgente', false, 'conception', 40),
  ('Préparer les fichiers d''impression', 'Formats, fonds perdus, découpe. Envoyer à l''imprimerie si sous-traité.', 'GRA', '{mariage,anniversaire,baby_shower,bapteme,corporate,ramadan,stand,autre}', -10, null, 'normale', true, 'production', 50),
  ('Acheter la matière première manquante', 'MDF, forex, polypro, vinyle, peinture… selon la fiche technique.', 'ACH', '{mariage,anniversaire,baby_shower,bapteme,corporate,ramadan,stand,autre}', -10, null, 'normale', false, 'achats', 55),
  ('Imprimer, découper et poser le vinyle', 'Panneaux, stickers, lettrage. Photo de chaque pièce finie.', 'GRA', '{mariage,anniversaire,baby_shower,bapteme,corporate,ramadan,stand,autre}', -6, null, 'normale', true, 'production', 60),
  ('Peindre les panneaux et estrades selon le thème', null, 'OMB', '{mariage,anniversaire,baby_shower,bapteme,corporate,ramadan,stand}', -5, null, 'normale', false, 'production', 65),
  ('Réserver le matériel de l''événement', 'Dans Dépôt & Stock : tables, structures, vases, lumières, câbles…', 'DEP', '{}', -7, null, 'normale', false, 'logistique', 70),
  ('Commander les fleurs', null, 'FLD', '{mariage,anniversaire,baby_shower,bapteme,corporate}', -5, null, 'normale', false, 'fleurs', 75),
  ('Réaliser les compositions florales', 'Photo des compositions terminées.', 'FLD', '{mariage,anniversaire,baby_shower,bapteme,corporate}', -1, '17:00', 'haute', false, 'fleurs', 80),
  ('Préparer les coffrets OHMYBOX', 'Assemblage, personnalisation, emballage, photo du lot fini.', 'OMB', '{ohmybox}', -2, null, 'haute', true, 'production', 85),
  ('Préparer et charger le matériel', 'Cocher « préparé » puis photo dans la voiture pour chaque article.', 'DEP', '{}', -1, '17:00', 'haute', false, 'logistique', 90),
  ('Livraison et installation', 'Photo de l''installation terminée.', 'TRA', '{}', 0, null, 'urgente', false, 'logistique', 95),
  ('Récupérer le matériel et le ranger au dépôt', 'Compter au retour : bon état, à réparer, cassé, manquant.', 'DEP', '{}', 1, '18:00', 'haute', false, 'logistique', 100)
) as t(title, descr, code, types, off, tm, prio, val, step, so)
join d on d.code = t.code;

with d as (select id, code from public.departments)
insert into public.recurring_tasks (title, description, department_id, weekday, priority)
select t.title, t.descr, d.id, t.wd, t.prio::public.task_priority
from (values
  ('Ranger le dépôt', 'Remettre chaque article à sa place, allées dégagées.', 'DEP', 1, 'normale'),
  ('Réparer le matériel abîmé', 'Voir Dépôt & Stock > À réparer.', 'DEP', 3, 'normale'),
  ('Trier et jeter ce qui ne sert plus', 'Matériel cassé ou irrécupérable : le noter « jeté » dans le stock.', 'DEP', 5, 'basse'),
  ('Ranger et nettoyer l''atelier', null, 'GRA', 6, 'normale'),
  ('Classer les figurines polypro par thème', null, 'OMB', 4, 'basse')
) as t(title, descr, code, wd, prio)
join d on d.code = t.code;

-- ==================== 20261126000008_fournisseurs_achats.sql ====================
-- =====================================================================
-- BOHEMIA OS — Migration 8 : fournisseurs, prestataires, achats, dépenses
-- - suppliers : fournisseurs de matière, prestataires (moquette, animation…),
--   sous-traitants (imprimerie, menuiserie…). Contacts visibles par l'équipe.
-- - event_services : prestations commandées pour un événement.
-- - purchase_requests / purchase_lines : demande → validation → commande →
--   réception (entrée automatique dans le stock).
-- - expenses : tous les montants payés ou à payer (prestations, achats, autres).
--   CONFIDENTIEL : direction + commerciale (finance.view), comme les budgets.
--   Base de la rentabilité par événement (étape 5).
-- =====================================================================

insert into public.permissions (key, label, module, sort_order) values
  ('suppliers.manage', 'Ajouter et modifier les fournisseurs et prestataires', 'Fournisseurs & achats', 100),
  ('purchases.validate', 'Valider ou refuser les demandes d''achat', 'Fournisseurs & achats', 101),
  ('purchases.manage', 'Commander et réceptionner les achats', 'Fournisseurs & achats', 102);

-- Achats & Matériaux : commandes, réceptions, fournisseurs ; Commercial : fournisseurs et prestataires
insert into public.employee_permissions (employee_id, permission, granted)
select e.id, p.perm, true
from public.employees e join public.departments d on d.id = e.department_id
cross join (values ('suppliers.manage'), ('purchases.manage')) as p(perm)
where d.code = 'ACH' or (d.code = 'COM' and p.perm = 'suppliers.manage')
on conflict do nothing;

create type public.supplier_kind as enum ('fournisseur', 'prestataire', 'sous_traitant');
create type public.service_status as enum ('a_reserver', 'reserve', 'confirme', 'realise', 'annule');
create type public.purchase_status as enum ('demande', 'validee', 'refusee', 'commandee', 'recue', 'annulee');

create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  kind public.supplier_kind not null default 'fournisseur',
  categories text[] not null default '{}',     -- ex. {Moquette} {Animation} {Imprimerie} {MDF, Forex}
  contact_name text,
  phone text,
  whatsapp text,
  email text,
  address text,
  notes text,
  rating int check (rating between 1 and 5),
  is_active boolean not null default true,
  created_by uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index suppliers_categories_idx on public.suppliers using gin (categories);

create table public.event_services (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  supplier_id uuid not null references public.suppliers (id) on delete restrict,
  description text not null check (length(trim(description)) > 0),   -- ex. Moquette rouge 40 m², DJ + animation 4 h
  service_date date,
  service_time time,
  status public.service_status not null default 'a_reserver',
  notes text,
  created_by uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index event_services_event_idx on public.event_services (event_id);
create index event_services_supplier_idx on public.event_services (supplier_id);

create table public.purchase_requests (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) > 0),
  details text,
  event_id uuid references public.events (id) on delete set null,
  supplier_id uuid references public.suppliers (id) on delete set null,
  needed_by date,
  status public.purchase_status not null default 'demande',
  requested_by uuid references public.employees (id) on delete set null default public.current_employee_id(),
  decided_by uuid references public.employees (id) on delete set null,
  decided_at timestamptz,
  decision_note text,
  ordered_by uuid references public.employees (id) on delete set null,
  ordered_at timestamptz,
  received_by uuid references public.employees (id) on delete set null,
  received_at timestamptz,
  received_photo_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index purchase_requests_status_idx on public.purchase_requests (status);

create table public.purchase_lines (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.purchase_requests (id) on delete cascade,
  label text not null check (length(trim(label)) > 0),
  qty numeric(10, 2) not null default 1 check (qty > 0),
  unit text not null default 'pièce',
  stock_item_id uuid references public.stock_items (id) on delete set null,   -- si renseigné : entre dans le stock à la réception
  sort_order int not null default 0
);

-- Montants (confidentiels)
create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  event_id uuid references public.events (id) on delete set null,
  supplier_id uuid references public.suppliers (id) on delete set null,
  service_id uuid references public.event_services (id) on delete cascade,
  purchase_id uuid references public.purchase_requests (id) on delete cascade,
  label text not null,
  amount_mad numeric(12, 2) not null check (amount_mad >= 0),
  paid_mad numeric(12, 2) not null default 0 check (paid_mad >= 0),
  due_date date,
  paid_at date,
  payment_method text,          -- espèces, virement, chèque
  invoice_path text,
  created_by uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index expenses_event_idx on public.expenses (event_id);
create unique index expenses_service_uq on public.expenses (service_id) where service_id is not null;
create unique index expenses_purchase_uq on public.expenses (purchase_id) where purchase_id is not null;

create trigger t_touch before update on public.suppliers for each row execute function public.touch_updated_at();
create trigger t_touch before update on public.event_services for each row execute function public.touch_updated_at();
create trigger t_touch before update on public.purchase_requests for each row execute function public.touch_updated_at();
create trigger t_touch before update on public.expenses for each row execute function public.touch_updated_at();
create trigger t_audit after insert or update or delete on public.suppliers for each row execute function public.audit_trigger();
create trigger t_audit after insert or update or delete on public.event_services for each row execute function public.audit_trigger();
create trigger t_audit after insert or update or delete on public.purchase_requests for each row execute function public.audit_trigger();
create trigger t_audit after insert or update or delete on public.expenses for each row execute function public.audit_trigger();

-- ---------------------------------------------------------------------
-- Circuit des achats
-- ---------------------------------------------------------------------
create or replace function public.purchase_decide(p_request uuid, p_ok boolean, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('purchases.validate') then raise exception 'Permission refusée'; end if;
  if not p_ok and coalesce(trim(p_note), '') = '' then raise exception 'Indiquez pourquoi la demande est refusée'; end if;
  update public.purchase_requests set status = case when p_ok then 'validee' else 'refusee' end::public.purchase_status,
    decided_by = public.current_employee_id(), decided_at = now(), decision_note = p_note
  where id = p_request and status = 'demande';
  if not found then raise exception 'Demande déjà traitée'; end if;
end $$;

create or replace function public.purchase_order(p_request uuid, p_supplier uuid default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('purchases.manage') then raise exception 'Permission refusée'; end if;
  update public.purchase_requests set status = 'commandee', ordered_by = public.current_employee_id(), ordered_at = now(),
    supplier_id = coalesce(p_supplier, supplier_id)
  where id = p_request and status = 'validee';
  if not found then raise exception 'La demande doit être validée avant d''être commandée'; end if;
end $$;

-- Réception : les lignes reliées à un article du stock y entrent automatiquement
create or replace function public.purchase_receive(p_request uuid, p_photo text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  l public.purchase_lines;
  v_title text;
begin
  if not (public.has_perm('purchases.manage') or public.has_perm('stock.manage')) then raise exception 'Permission refusée'; end if;
  update public.purchase_requests set status = 'recue', received_by = public.current_employee_id(), received_at = now(),
    received_photo_path = coalesce(p_photo, received_photo_path)
  where id = p_request and status in ('validee', 'commandee')
  returning title into v_title;
  if not found then raise exception 'Cet achat ne peut pas être réceptionné'; end if;
  for l in select * from public.purchase_lines where request_id = p_request and stock_item_id is not null loop
    update public.stock_items set qty_good = qty_good + ceil(l.qty)::int where id = l.stock_item_id;
    insert into public.stock_movements (item_id, kind, qty, detail, photo_path)
    values (l.stock_item_id, 'entree', ceil(l.qty)::int, 'Achat reçu : ' || v_title, p_photo);
  end loop;
end $$;

-- Notifications
create or replace function public.purchase_after_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_to uuid;
  v_link text := '/achats/' || new.id;
begin
  if tg_op = 'INSERT' then
    for v_to in
      select e.id from public.employees e where e.status = 'actif' and (e.role = 'admin'
        or exists (select 1 from public.employee_permissions ep where ep.employee_id = e.id and ep.permission = 'purchases.validate' and ep.granted))
    loop
      perform public.notify(v_to, 'achat_demande', 'Demande d''achat : ' || new.title, coalesce('Pour le ' || to_char(new.needed_by, 'DD/MM'), null), v_link);
    end loop;
  elsif new.status is distinct from old.status then
    if new.status in ('validee', 'refusee') then
      perform public.notify(new.requested_by, 'achat_' || new.status,
        'Achat ' || case when new.status = 'validee' then 'validé' else 'refusé' end || ' : ' || new.title, new.decision_note, v_link);
      if new.status = 'validee' then
        for v_to in select e.id from public.employees e join public.departments d on d.id = e.department_id
          where d.code = 'ACH' and e.status = 'actif' loop
          perform public.notify(v_to, 'achat_a_commander', 'À commander : ' || new.title, coalesce('Pour le ' || to_char(new.needed_by, 'DD/MM'), null), v_link);
        end loop;
      end if;
    elsif new.status = 'recue' then
      perform public.notify(new.requested_by, 'achat_recu', 'Achat reçu : ' || new.title, null, v_link);
    end if;
  end if;
  return new;
end $$;
create trigger t_notify after insert or update of status on public.purchase_requests
  for each row execute function public.purchase_after_change();

-- ---------------------------------------------------------------------
-- Sécurité
-- ---------------------------------------------------------------------
alter table public.suppliers enable row level security;
alter table public.event_services enable row level security;
alter table public.purchase_requests enable row level security;
alter table public.purchase_lines enable row level security;
alter table public.expenses enable row level security;

create policy sup_read on public.suppliers for select to authenticated using (true);
create policy sup_write on public.suppliers for all to authenticated
  using (public.has_perm('suppliers.manage')) with check (public.has_perm('suppliers.manage'));

create policy svc_read on public.event_services for select to authenticated using (true);
create policy svc_write on public.event_services for all to authenticated
  using (public.has_perm('events.manage') or public.has_perm('suppliers.manage'))
  with check (public.has_perm('events.manage') or public.has_perm('suppliers.manage'));

-- Achats : chacun voit les siennes ; acheteurs et validateurs voient tout
create or replace function public.can_see_purchase(p_request uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_perm('purchases.manage') or public.has_perm('purchases.validate') or public.has_perm('stock.manage')
    or exists (select 1 from public.purchase_requests r where r.id = p_request and r.requested_by = public.current_employee_id())
$$;
create policy pur_read on public.purchase_requests for select to authenticated using (public.can_see_purchase(id));
create policy pur_insert on public.purchase_requests for insert to authenticated
  with check (requested_by = public.current_employee_id() and status = 'demande');
-- Modifier : le demandeur tant que c'est en demande (ou pour annuler) ; les acheteurs ; les statuts passent par les fonctions
create policy pur_update on public.purchase_requests for update to authenticated
  using ((requested_by = public.current_employee_id() and status = 'demande') or public.has_perm('purchases.manage'))
  with check ((requested_by = public.current_employee_id() and status in ('demande', 'annulee')) or public.has_perm('purchases.manage'));

create policy pl_read on public.purchase_lines for select to authenticated using (public.can_see_purchase(request_id));
create policy pl_write on public.purchase_lines for all to authenticated
  using (exists (select 1 from public.purchase_requests r where r.id = request_id
    and ((r.requested_by = public.current_employee_id() and r.status = 'demande') or public.has_perm('purchases.manage'))))
  with check (exists (select 1 from public.purchase_requests r where r.id = request_id
    and ((r.requested_by = public.current_employee_id() and r.status = 'demande') or public.has_perm('purchases.manage'))));

create policy exp_all on public.expenses for all to authenticated
  using (public.has_perm('finance.view')) with check (public.has_perm('finance.view'));

-- Garde : le statut d'une demande ne change que par les fonctions (sauf annulation par le demandeur)
create or replace function public.purchase_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user = 'authenticated' and new.status is distinct from old.status
     and not (new.status = 'annulee' and old.status in ('demande', 'validee')) then
    raise exception 'Utilisez les boutons Valider, Commander ou Réceptionner';
  end if;
  return new;
end $$;
create trigger t_guard before update on public.purchase_requests for each row execute function public.purchase_guard();

revoke execute on function public.purchase_decide(uuid, boolean, text) from public, anon;
revoke execute on function public.purchase_order(uuid, uuid) from public, anon;
revoke execute on function public.purchase_receive(uuid, text) from public, anon;
grant execute on function public.purchase_decide(uuid, boolean, text) to authenticated;
grant execute on function public.purchase_order(uuid, uuid) to authenticated;
grant execute on function public.purchase_receive(uuid, text) to authenticated;

-- Photos de réception et factures (dossier purchases/<id>/ et expenses/<id>/)
insert into storage.buckets (id, name, public, file_size_limit) values ('purchase-files', 'purchase-files', false, 15728640)
on conflict (id) do nothing;
create policy "achats lecture" on storage.objects for select to authenticated
  using (bucket_id = 'purchase-files' and (public.has_perm('purchases.manage') or public.has_perm('finance.view') or public.has_perm('stock.manage')));
create policy "achats depot" on storage.objects for insert to authenticated
  with check (bucket_id = 'purchase-files' and (public.has_perm('purchases.manage') or public.has_perm('finance.view') or public.has_perm('stock.manage')));

-- Prestataires principaux connus (à compléter : téléphone, WhatsApp…)
insert into public.suppliers (name, kind, categories, notes) values
  ('Moquette (prestataire principal)', 'prestataire', '{Moquette}', 'À compléter : nom exact, téléphone, tarifs au m².'),
  ('Mouna — Animation', 'prestataire', '{Animation}', 'À compléter : téléphone, formules.'),
  ('Imprimerie (sous-traitance grand format)', 'sous_traitant', '{Imprimerie,Vinyle}', 'À compléter.');

-- ==================== 20261126000009_fiche_employe_outillage.sql ====================
-- =====================================================================
-- BOHEMIA OS : fiche employé complète (données personnelles réservées
-- à la Direction), seuil d'alerte du stock, prêt d'outillage (visseuses…)
-- =====================================================================

-- ---------------------------------------------------------------------
-- Données personnelles : table séparée, lisible par la Direction seulement
-- ---------------------------------------------------------------------
create table public.employee_private (
  employee_id uuid primary key references public.employees (id) on delete cascade,
  cin text,                      -- n° de carte d'identité nationale
  birth_date date,
  address text,
  emergency_name text,           -- personne à prévenir
  emergency_phone text,
  contract_type text,            -- CDI, CDD, ANAPEC, stage, journalier, freelance
  contract_end date,
  cnss_number text,
  bank_rib text,
  updated_at timestamptz not null default now()
);
alter table public.employee_private enable row level security;
create policy emp_private_admin on public.employee_private for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
create trigger t_touch before update on public.employee_private for each row execute function public.touch_updated_at();
create trigger t_audit after insert or update or delete on public.employee_private for each row execute function public.audit_trigger();

-- ---------------------------------------------------------------------
-- Stock : seuil d'alerte (« si un truc manque »)
-- ---------------------------------------------------------------------
alter table public.stock_items add column min_qty int not null default 0 check (min_qty >= 0);

create or replace function public.stock_low_alert()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_to uuid;
begin
  if new.min_qty > 0 and new.qty_good < new.min_qty
     and (old.qty_good >= old.min_qty or old.qty_good > new.qty_good or old.min_qty <> new.min_qty) then
    for v_to in
      select e.id from public.employees e left join public.departments d on d.id = e.department_id
      where e.status = 'actif' and (e.role = 'admin' or d.code in ('DEP', 'ACH'))
    loop
      perform public.notify(v_to, 'stock_bas', 'Stock bas : ' || new.name,
        'Il reste ' || new.qty_good || ' en bon état (minimum ' || new.min_qty || ').', '/stock/' || new.id,
        'stock_bas:' || new.id || ':' || new.qty_good);
    end loop;
  end if;
  return new;
end $$;
create trigger t_low_alert after update of qty_good, min_qty on public.stock_items
  for each row execute function public.stock_low_alert();

-- ---------------------------------------------------------------------
-- Prêt d'outillage : qui a pris la visseuse, quand elle revient
-- ---------------------------------------------------------------------
create table public.tool_loans (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.stock_items (id) on delete cascade,
  employee_id uuid not null references public.employees (id) on delete restrict,
  qty int not null default 1 check (qty > 0),
  event_id uuid references public.events (id) on delete set null,
  taken_at timestamptz not null default now(),
  due_back date,
  returned_at timestamptz,
  returned_ok boolean,
  note text,
  created_by uuid references public.employees (id) on delete set null default public.current_employee_id()
);
create index tool_loans_open_idx on public.tool_loans (item_id) where returned_at is null;
alter table public.tool_loans enable row level security;
create policy loans_read on public.tool_loans for select to authenticated using (true);

create or replace function public.tool_lend(p_item uuid, p_employee uuid, p_qty int, p_due date default null, p_event uuid default null, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_free int;
  v_id uuid;
begin
  if not public.can_move_stock() then raise exception 'Permission refusée'; end if;
  select i.qty_good - coalesce((select sum(l.qty) from public.tool_loans l where l.item_id = i.id and l.returned_at is null), 0)
    into v_free from public.stock_items i where i.id = p_item;
  if v_free is null then raise exception 'Article introuvable'; end if;
  if p_qty > v_free then raise exception 'Il n''en reste que % au dépôt', greatest(v_free, 0); end if;
  insert into public.tool_loans (item_id, employee_id, qty, due_back, event_id, note)
  values (p_item, p_employee, p_qty, p_due, p_event, p_note) returning id into v_id;
  return v_id;
end $$;

create or replace function public.tool_return(p_loan uuid, p_ok boolean default true, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  l public.tool_loans;
begin
  if not public.can_move_stock() then raise exception 'Permission refusée'; end if;
  update public.tool_loans set returned_at = now(), returned_ok = p_ok, note = coalesce(p_note, note)
  where id = p_loan and returned_at is null returning * into l;
  if not found then raise exception 'Déjà rendu'; end if;
  if not p_ok then
    perform public.stock_flag(l.item_id, l.qty, 'repair', coalesce(p_note, 'Rendu abîmé'));
  end if;
end $$;

revoke execute on function public.tool_lend(uuid, uuid, int, date, uuid, text) from public, anon;
revoke execute on function public.tool_return(uuid, boolean, text) from public, anon;
grant execute on function public.tool_lend(uuid, uuid, int, date, uuid, text) to authenticated;
grant execute on function public.tool_return(uuid, boolean, text) to authenticated;

-- Outillage de départ (à compléter dans l'inventaire)
insert into public.stock_items (name, category_id, unit, min_qty, notes)
select v.name, c.id, 'pièce', v.min_qty, 'À compléter : quantité, emplacement, photo.'
from (values ('Visseuse sans fil', 2), ('Perceuse', 1), ('Agrafeuse murale', 2), ('Escabeau', 1), ('Pistolet à colle', 2)) as v(name, min_qty)
cross join public.stock_categories c where c.name = 'Outillage & machines'
  and not exists (select 1 from public.stock_items i where i.name = v.name);

-- ==================== 20261127000010_circuit_client.sql ====================
-- =====================================================================
-- BOHEMIA OS : circuit client
-- clients → devis → contrat → factures et paiements (confidentiel)
-- conception de la déco → validation par la cliente (lien sans compte)
-- → tâches de production (impression, vinyle, découpe, peinture, pose)
-- =====================================================================

insert into public.permissions (key, label, module, sort_order) values
  ('clients.manage', 'Gérer les fiches clients', 'Clients', 70),
  ('design.manage', 'Envoyer des maquettes à valider par la cliente', 'Conception', 71)
on conflict (key) do nothing;
insert into public.role_permissions (role, permission) values ('manager', 'design.manage') on conflict do nothing;
-- Commercial : clients ; Graphisme : maquettes
insert into public.employee_permissions (employee_id, permission, granted)
select e.id, 'clients.manage', true from public.employees e join public.departments d on d.id = e.department_id where d.code = 'COM'
on conflict do nothing;
insert into public.employee_permissions (employee_id, permission, granted)
select e.id, 'design.manage', true from public.employees e join public.departments d on d.id = e.department_id where d.code in ('GRA', 'OMB')
on conflict do nothing;

-- ---------------------------------------------------------------------
-- Coordonnées de l'entreprise pour les documents
-- ---------------------------------------------------------------------
alter table public.company_settings
  add column legal_name text not null default 'Bohemia Events',
  add column address text,
  add column phone text,
  add column email text,
  add column ice text,
  add column rc text,
  add column if_number text,
  add column patente text,
  add column bank_name text,
  add column rib text,
  add column vat_rate numeric(5, 2) not null default 20,
  add column deposit_pct numeric(5, 2) not null default 50,
  add column quote_validity_days int not null default 15,
  add column quote_terms text not null default
'Devis valable 15 jours. Acompte de 50 % à la confirmation, solde au plus tard 48 h avant l''événement.
Toute modification après validation de la maquette peut entraîner un supplément.
Le matériel loué reste la propriété de Bohemia Events : toute casse ou perte sera facturée.',
  add column contract_terms text not null default
'Article 1 — Objet
Le présent contrat a pour objet la conception, la fourniture et l''installation de la décoration de l''événement décrit ci-dessus, conformément au devis {{devis}} accepté par le client.

Article 2 — Prix et paiement
Le prix total est de {{total}} TTC. Un acompte de {{acompte}} est versé à la signature ; le solde est réglé au plus tard 48 heures avant l''événement.

Article 3 — Validation de la décoration
Les maquettes sont soumises au client avant fabrication. Toute modification demandée après validation peut entraîner un supplément et un délai.

Article 4 — Installation et démontage
Le client garantit l''accès au lieu aux horaires prévus : installation le {{installation}}, démontage le {{demontage}}. Tout retard d''accès indépendant de Bohemia Events ne pourra lui être reproché.

Article 5 — Matériel
Le matériel mis à disposition reste la propriété de Bohemia Events. Toute casse, perte ou dégradation constatée au démontage sera facturée au prix de remplacement.

Article 6 — Annulation
En cas d''annulation par le client moins de 30 jours avant l''événement, l''acompte reste acquis à Bohemia Events. Moins de 7 jours avant, 100 % du montant est dû.

Article 7 — Litiges
Les parties s''efforceront de régler à l''amiable tout différend. À défaut, les tribunaux de Casablanca sont seuls compétents.';

-- ---------------------------------------------------------------------
-- Clients
-- ---------------------------------------------------------------------
create table public.clients (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'particulier' check (kind in ('particulier', 'entreprise')),
  name text not null check (length(trim(name)) > 0),
  contact_name text,
  phone text,
  whatsapp text,
  email text,
  address text,
  city text default 'Casablanca',
  ice text,
  source text,                 -- Instagram, bouche-à-oreille, site…
  notes text,
  created_by uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index clients_name_idx on public.clients (lower(name));
alter table public.events add column client_id uuid references public.clients (id) on delete set null;
create index events_client_idx on public.events (client_id);

-- Les événements existants : une fiche client par nom distinct
insert into public.clients (name, phone)
select distinct on (lower(trim(client_name))) trim(client_name), client_phone from public.events
where coalesce(trim(client_name), '') <> '' order by lower(trim(client_name)), created_at desc;
update public.events e set client_id = c.id from public.clients c
where e.client_id is null and lower(trim(e.client_name)) = lower(c.name);

-- ---------------------------------------------------------------------
-- Numérotation : DV-2026-0001, FA-2026-0001, CT-2026-0001
-- ---------------------------------------------------------------------
create table public.doc_counters (prefix text not null, year int not null, last int not null default 0, primary key (prefix, year));
create or replace function public.next_doc_number(p_prefix text)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_year int := extract(year from public.local_today())::int;
  v_n int;
begin
  insert into public.doc_counters (prefix, year, last) values (p_prefix, v_year, 1)
  on conflict (prefix, year) do update set last = public.doc_counters.last + 1
  returning last into v_n;
  return p_prefix || '-' || v_year || '-' || lpad(v_n::text, 4, '0');
end $$;
revoke execute on function public.next_doc_number(text) from public, anon;
grant execute on function public.next_doc_number(text) to authenticated;

-- ---------------------------------------------------------------------
-- Devis
-- ---------------------------------------------------------------------
create type public.quote_status as enum ('brouillon', 'envoye', 'accepte', 'refuse', 'annule');
create table public.quotes (
  id uuid primary key default gen_random_uuid(),
  number text not null unique default public.next_doc_number('DV'),
  event_id uuid references public.events (id) on delete set null,
  client_id uuid references public.clients (id) on delete set null,
  title text not null default 'Décoration',
  status public.quote_status not null default 'brouillon',
  issue_date date not null default public.local_today(),
  valid_until date,
  vat_rate numeric(5, 2) not null default 20 check (vat_rate between 0 and 30),
  discount_mad numeric(12, 2) not null default 0 check (discount_mad >= 0),
  deposit_pct numeric(5, 2) not null default 50 check (deposit_pct between 0 and 100),
  intro text,
  terms text,
  subtotal_mad numeric(12, 2) not null default 0,     -- HT après remise
  vat_mad numeric(12, 2) not null default 0,
  total_mad numeric(12, 2) not null default 0,        -- TTC
  sent_at timestamptz,
  decided_at timestamptz,
  created_by uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index quotes_event_idx on public.quotes (event_id);
create table public.quote_lines (
  id uuid primary key default gen_random_uuid(),
  quote_id uuid not null references public.quotes (id) on delete cascade,
  section text,                -- Décoration, Mobilier, Fleurs, Animation…
  label text not null check (length(trim(label)) > 0),
  details text,
  qty numeric(10, 2) not null default 1 check (qty > 0),
  unit_price numeric(12, 2) not null default 0 check (unit_price >= 0),
  sort_order int not null default 0
);
create index quote_lines_quote_idx on public.quote_lines (quote_id, sort_order);

create or replace function public.quote_recompute(p_quote uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_sum numeric;
  q public.quotes;
begin
  select * into q from public.quotes where id = p_quote;
  if not found then return; end if;
  select coalesce(sum(round(qty * unit_price, 2)), 0) into v_sum from public.quote_lines where quote_id = p_quote;
  v_sum := greatest(v_sum - q.discount_mad, 0);
  update public.quotes set subtotal_mad = v_sum, vat_mad = round(v_sum * q.vat_rate / 100, 2),
    total_mad = v_sum + round(v_sum * q.vat_rate / 100, 2)
  where id = p_quote;
end $$;
create or replace function public.quote_lines_after()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.quote_recompute(coalesce(new.quote_id, old.quote_id));
  return null;
end $$;
create trigger t_recompute after insert or update or delete on public.quote_lines for each row execute function public.quote_lines_after();
create or replace function public.quotes_after()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or (new.discount_mad, new.vat_rate) is distinct from (old.discount_mad, old.vat_rate) then
    perform public.quote_recompute(new.id);
  end if;
  -- Devis accepté : le montant devient celui de l'événement, et un prospect devient confirmé
  if new.status = 'accepte' and (tg_op = 'INSERT' or old.status is distinct from 'accepte') and new.event_id is not null then
    insert into public.event_finances (event_id, quote_mad) values (new.event_id, new.total_mad)
    on conflict (event_id) do update set quote_mad = excluded.quote_mad, updated_at = now();
    update public.events set status = 'confirme' where id = new.event_id and status in ('prospect', 'devis_envoye');
  elsif new.status = 'envoye' and (tg_op = 'INSERT' or old.status is distinct from 'envoye') and new.event_id is not null then
    update public.events set status = 'devis_envoye' where id = new.event_id and status = 'prospect';
  end if;
  return null;
end $$;
create trigger t_after after insert or update on public.quotes for each row execute function public.quotes_after();
-- Le total d'un devis accepté suit les modifications de lignes
create or replace function public.quote_total_sync()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'accepte' and new.event_id is not null and new.total_mad is distinct from old.total_mad then
    update public.event_finances set quote_mad = new.total_mad, updated_at = now() where event_id = new.event_id;
  end if;
  return null;
end $$;
create trigger t_total_sync after update of total_mad on public.quotes for each row execute function public.quote_total_sync();

-- ---------------------------------------------------------------------
-- Contrats
-- ---------------------------------------------------------------------
create table public.contracts (
  id uuid primary key default gen_random_uuid(),
  number text not null unique default public.next_doc_number('CT'),
  quote_id uuid references public.quotes (id) on delete set null,
  event_id uuid references public.events (id) on delete set null,
  client_id uuid references public.clients (id) on delete set null,
  body text not null,
  status text not null default 'brouillon' check (status in ('brouillon', 'envoye', 'signe', 'annule')),
  signed_at date,
  signed_file_path text,
  created_by uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Factures et paiements
-- ---------------------------------------------------------------------
create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  number text not null unique default public.next_doc_number('FA'),
  kind text not null default 'totale' check (kind in ('acompte', 'solde', 'totale')),
  quote_id uuid references public.quotes (id) on delete set null,
  event_id uuid references public.events (id) on delete set null,
  client_id uuid references public.clients (id) on delete set null,
  issue_date date not null default public.local_today(),
  due_date date,
  vat_rate numeric(5, 2) not null default 20,
  subtotal_mad numeric(12, 2) not null default 0,
  vat_mad numeric(12, 2) not null default 0,
  total_mad numeric(12, 2) not null default 0,
  paid_mad numeric(12, 2) not null default 0,
  status text not null default 'emise' check (status in ('emise', 'partielle', 'payee', 'annulee')),
  notes text,
  created_by uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index invoices_event_idx on public.invoices (event_id);
create table public.invoice_lines (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices (id) on delete cascade,
  label text not null,
  details text,
  qty numeric(10, 2) not null default 1,
  unit_price numeric(12, 2) not null default 0,
  sort_order int not null default 0
);
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid references public.invoices (id) on delete cascade,
  event_id uuid references public.events (id) on delete set null,
  amount_mad numeric(12, 2) not null check (amount_mad > 0),
  paid_on date not null default public.local_today(),
  method text not null default 'Virement',   -- Espèces, Virement, Chèque, Carte
  reference text,
  note text,
  created_by uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now()
);
create index payments_event_idx on public.payments (event_id);

create or replace function public.invoice_recompute(p_invoice uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_sub numeric;
  v_paid numeric;
  i public.invoices;
begin
  select * into i from public.invoices where id = p_invoice;
  if not found then return; end if;
  select coalesce(sum(round(qty * unit_price, 2)), 0) into v_sub from public.invoice_lines where invoice_id = p_invoice;
  select coalesce(sum(amount_mad), 0) into v_paid from public.payments where invoice_id = p_invoice;
  update public.invoices set subtotal_mad = v_sub, vat_mad = round(v_sub * vat_rate / 100, 2),
    total_mad = v_sub + round(v_sub * vat_rate / 100, 2), paid_mad = v_paid,
    status = case when status = 'annulee' then 'annulee'
                  when v_paid >= v_sub + round(v_sub * vat_rate / 100, 2) and v_sub > 0 then 'payee'
                  when v_paid > 0 then 'partielle' else 'emise' end
  where id = p_invoice;
end $$;
create or replace function public.invoice_lines_after()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.invoice_recompute(coalesce(new.invoice_id, old.invoice_id));
  return null;
end $$;
create trigger t_recompute after insert or update or delete on public.invoice_lines for each row execute function public.invoice_lines_after();

-- Paiement : met à jour la facture et le « déjà payé » de l'événement
create or replace function public.payments_after()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_event uuid := coalesce(new.event_id, old.event_id);
  v_paid numeric;
  v_quote numeric;
begin
  if coalesce(new.invoice_id, old.invoice_id) is not null then perform public.invoice_recompute(coalesce(new.invoice_id, old.invoice_id)); end if;
  if v_event is not null then
    select coalesce(sum(amount_mad), 0) into v_paid from public.payments where event_id = v_event;
    select quote_mad into v_quote from public.event_finances where event_id = v_event;
    insert into public.event_finances (event_id, paid_mad, payment_status)
    values (v_event, v_paid, case when v_paid <= 0 then 'non_paye' when v_quote is not null and v_paid >= v_quote then 'paye' else 'acompte' end)
    on conflict (event_id) do update set paid_mad = excluded.paid_mad, payment_status = excluded.payment_status, updated_at = now();
  end if;
  return null;
end $$;
create trigger t_after after insert or update or delete on public.payments for each row execute function public.payments_after();

-- Facture créée à partir d'un devis : totale, acompte (x %) ou solde (total − factures déjà émises)
create or replace function public.invoice_from_quote(p_quote uuid, p_kind text, p_pct numeric default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  q public.quotes;
  v_id uuid;
  v_already numeric;
  v_ht numeric;
  v_due int;
begin
  if not public.has_perm('finance.view') then raise exception 'Permission refusée'; end if;
  select * into q from public.quotes where id = p_quote;
  if not found then raise exception 'Devis introuvable'; end if;
  if q.status <> 'accepte' then raise exception 'Le devis doit être accepté avant de facturer'; end if;
  insert into public.invoices (kind, quote_id, event_id, client_id, vat_rate, due_date)
  values (p_kind, q.id, q.event_id, q.client_id, q.vat_rate, public.local_today() + 7) returning id into v_id;
  if p_kind = 'totale' then
    insert into public.invoice_lines (invoice_id, label, details, qty, unit_price, sort_order)
    select v_id, label, details, qty, unit_price, sort_order from public.quote_lines where quote_id = q.id;
    if q.discount_mad > 0 then
      -- remise portée sur une ligne négative impossible (prix ≥ 0) : on l'intègre en une ligne récapitulative
      delete from public.invoice_lines where invoice_id = v_id;
      insert into public.invoice_lines (invoice_id, label, details, qty, unit_price)
      values (v_id, q.title || ' — selon devis ' || q.number, 'Remise de ' || q.discount_mad || ' DH incluse', 1, q.subtotal_mad);
    end if;
  elsif p_kind = 'acompte' then
    v_ht := round(q.subtotal_mad * coalesce(p_pct, q.deposit_pct) / 100, 2);
    insert into public.invoice_lines (invoice_id, label, qty, unit_price)
    values (v_id, 'Acompte de ' || trim(to_char(coalesce(p_pct, q.deposit_pct), 'FM990.##')) || ' % sur devis ' || q.number || ' — ' || q.title, 1, v_ht);
  else
    select coalesce(sum(subtotal_mad), 0) into v_already from public.invoices
    where quote_id = q.id and id <> v_id and status <> 'annulee';
    v_ht := greatest(q.subtotal_mad - v_already, 0);
    insert into public.invoice_lines (invoice_id, label, details, qty, unit_price)
    values (v_id, 'Solde sur devis ' || q.number || ' — ' || q.title, case when v_already > 0 then 'Déduction des acomptes facturés : ' || v_already || ' DH HT' end, 1, v_ht);
  end if;
  return v_id;
end $$;

-- ---------------------------------------------------------------------
-- Maquettes à valider par la cliente → production
-- ---------------------------------------------------------------------
create table public.design_proofs (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  title text not null check (length(trim(title)) > 0),   -- Panneau de bienvenue, Arche, Plan de table…
  version int not null default 1,
  file_path text not null,
  note text,                                             -- message pour la cliente
  status text not null default 'a_valider' check (status in ('a_valider', 'valide', 'a_modifier', 'annule')),
  share_token text not null unique default encode(extensions.gen_random_bytes(18), 'hex'),
  production_steps text[] not null default '{}',         -- impression, vinyle, decoupe, peinture, pose
  production_due date,
  client_comment text,
  decided_at timestamptz,
  created_by uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint proof_steps_ok check (production_steps <@ array['impression', 'vinyle', 'decoupe', 'peinture', 'pose']::text[])
);
create index design_proofs_event_idx on public.design_proofs (event_id);
alter table public.tasks add column proof_id uuid references public.design_proofs (id) on delete set null;

-- Après la décision de la cliente : tâches de production, ou correction
create or replace function public.proof_after_decision()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  e public.events;
  v_step text;
  v_dep uuid;
  v_gra uuid := (select id from public.departments where code = 'GRA');
  v_due date;
  v_label text;
begin
  if new.status is not distinct from old.status then return new; end if;
  select * into e from public.events where id = new.event_id;
  if new.status = 'valide' then
    perform public.notify(new.created_by, 'maquette_validee', 'Maquette validée : ' || new.title, coalesce(e.name, '') || coalesce(' — « ' || new.client_comment || ' »', ''), '/evenements/' || new.event_id || '/conception');
    foreach v_step in array new.production_steps loop
      v_label := case v_step when 'impression' then 'Imprimer' when 'vinyle' then 'Découper et poser le vinyle' when 'decoupe' then 'Découper'
                             when 'peinture' then 'Peindre' else 'Poser sur place' end;
      v_dep := case when v_step = 'pose' then (select id from public.departments where code = 'DEP') else v_gra end;
      v_due := case when v_step = 'pose' then e.event_date
                    else greatest(coalesce(new.production_due, e.event_date - 2), public.local_today()) end;
      insert into public.tasks (title, description, assignee_id, department_id, event_id, priority, planned_date, due_date,
        requires_validation, created_by, auto_generated, proof_id)
      values (v_label || ' : ' || new.title, 'Maquette validée par la cliente (version ' || new.version || '). Prendre une photo de l''article fini.',
        public.department_lead(v_dep), v_dep, new.event_id,
        case when v_due - public.local_today() <= 2 then 'haute' else 'normale' end::public.task_priority,
        v_due, v_due, true, new.created_by, true, new.id);
    end loop;
  elsif new.status = 'a_modifier' then
    perform public.notify(new.created_by, 'maquette_a_modifier', 'À modifier : ' || new.title, new.client_comment, '/evenements/' || new.event_id || '/conception');
    insert into public.tasks (title, description, assignee_id, department_id, event_id, priority, planned_date, due_date, requires_validation, created_by, auto_generated, proof_id)
    values ('Corriger la maquette : ' || new.title, 'Demande de la cliente : ' || coalesce(new.client_comment, '—'),
      coalesce(new.created_by, public.department_lead(v_gra)), v_gra, new.event_id, 'haute',
      public.local_today(), public.local_today() + 1, false, new.created_by, true, new.id);
  end if;
  return new;
end $$;
create trigger t_decision after update of status on public.design_proofs for each row execute function public.proof_after_decision();

-- Décision depuis le lien envoyé à la cliente (appelée côté serveur avec la clé de service)
create or replace function public.proof_client_decide(p_token text, p_ok boolean, p_comment text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not p_ok and coalesce(trim(p_comment), '') = '' then raise exception 'Dites-nous ce qu''il faut modifier'; end if;
  update public.design_proofs set status = case when p_ok then 'valide' else 'a_modifier' end,
    client_comment = nullif(trim(p_comment), ''), decided_at = now()
  where share_token = p_token and status = 'a_valider';
  if not found then raise exception 'Cette maquette a déjà reçu une réponse'; end if;
end $$;
revoke execute on function public.proof_client_decide(text, boolean, text) from public, anon, authenticated;
grant execute on function public.proof_client_decide(text, boolean, text) to service_role;

-- Validation en interne (la cliente a répondu sur WhatsApp, au téléphone…)
create or replace function public.proof_decide(p_proof uuid, p_ok boolean, p_comment text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.has_perm('design.manage') or public.has_perm('events.manage')) then raise exception 'Permission refusée'; end if;
  if not p_ok and coalesce(trim(p_comment), '') = '' then raise exception 'Indiquez ce qu''il faut modifier'; end if;
  update public.design_proofs set status = case when p_ok then 'valide' else 'a_modifier' end,
    client_comment = nullif(trim(p_comment), ''), decided_at = now()
  where id = p_proof and status = 'a_valider';
  if not found then raise exception 'Cette maquette a déjà reçu une réponse'; end if;
end $$;
revoke execute on function public.proof_decide(uuid, boolean, text) from public, anon;
grant execute on function public.proof_decide(uuid, boolean, text) to authenticated;

-- ---------------------------------------------------------------------
-- Sécurité
-- ---------------------------------------------------------------------
create trigger t_touch before update on public.clients for each row execute function public.touch_updated_at();
create trigger t_touch before update on public.quotes for each row execute function public.touch_updated_at();
create trigger t_touch before update on public.contracts for each row execute function public.touch_updated_at();
create trigger t_touch before update on public.invoices for each row execute function public.touch_updated_at();
create trigger t_touch before update on public.design_proofs for each row execute function public.touch_updated_at();
create trigger t_audit after insert or update or delete on public.quotes for each row execute function public.audit_trigger();
create trigger t_audit after insert or update or delete on public.invoices for each row execute function public.audit_trigger();
create trigger t_audit after insert or update or delete on public.payments for each row execute function public.audit_trigger();
create trigger t_audit after insert or update or delete on public.contracts for each row execute function public.audit_trigger();

alter table public.clients enable row level security;
alter table public.doc_counters enable row level security;
alter table public.quotes enable row level security;
alter table public.quote_lines enable row level security;
alter table public.contracts enable row level security;
alter table public.invoices enable row level security;
alter table public.invoice_lines enable row level security;
alter table public.payments enable row level security;
alter table public.design_proofs enable row level security;

create policy clients_read on public.clients for select to authenticated
  using (public.has_perm('clients.manage') or public.has_perm('events.manage') or public.has_perm('finance.view'));
create policy clients_write on public.clients for all to authenticated
  using (public.has_perm('clients.manage') or public.has_perm('events.manage'))
  with check (public.has_perm('clients.manage') or public.has_perm('events.manage'));

-- Devis, contrats, factures, paiements : Direction et commerciale uniquement
create policy quotes_all on public.quotes for all to authenticated using (public.has_perm('finance.view')) with check (public.has_perm('finance.view'));
create policy qlines_all on public.quote_lines for all to authenticated using (public.has_perm('finance.view')) with check (public.has_perm('finance.view'));
create policy contracts_all on public.contracts for all to authenticated using (public.has_perm('finance.view')) with check (public.has_perm('finance.view'));
create policy invoices_all on public.invoices for all to authenticated using (public.has_perm('finance.view')) with check (public.has_perm('finance.view'));
create policy ilines_all on public.invoice_lines for all to authenticated using (public.has_perm('finance.view')) with check (public.has_perm('finance.view'));
create policy payments_all on public.payments for all to authenticated using (public.has_perm('finance.view')) with check (public.has_perm('finance.view'));

create policy proofs_read on public.design_proofs for select to authenticated using (true);
create policy proofs_write on public.design_proofs for insert to authenticated
  with check (public.has_perm('design.manage') or public.has_perm('events.manage'));
create policy proofs_update on public.design_proofs for update to authenticated
  using (public.has_perm('design.manage') or public.has_perm('events.manage'))
  with check (public.has_perm('design.manage') or public.has_perm('events.manage'));
create policy proofs_delete on public.design_proofs for delete to authenticated
  using (status = 'a_valider' and (public.has_perm('design.manage') or public.has_perm('events.manage')));
-- La décision passe par les fonctions (traçabilité)
create or replace function public.proof_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user = 'authenticated' and new.status is distinct from old.status and new.status <> 'annule' then
    raise exception 'Utilisez les boutons Validé / À modifier';
  end if;
  if current_user = 'authenticated' and new.share_token is distinct from old.share_token then
    raise exception 'Lien non modifiable';
  end if;
  return new;
end $$;
create trigger t_guard before update on public.design_proofs for each row execute function public.proof_guard();

revoke execute on function public.invoice_from_quote(uuid, text, numeric) from public, anon;
grant execute on function public.invoice_from_quote(uuid, text, numeric) to authenticated;
revoke execute on function public.quote_recompute(uuid) from public, anon, authenticated;
revoke execute on function public.invoice_recompute(uuid) from public, anon, authenticated;

-- Fichiers : maquettes (lisibles par l'équipe) et documents signés (finance)
insert into storage.buckets (id, name, public, file_size_limit) values ('design-proofs', 'design-proofs', false, 26214400)
on conflict (id) do nothing;
insert into storage.buckets (id, name, public, file_size_limit) values ('client-docs', 'client-docs', false, 15728640)
on conflict (id) do nothing;
create policy "maquettes lecture" on storage.objects for select to authenticated using (bucket_id = 'design-proofs');
create policy "maquettes depot" on storage.objects for insert to authenticated
  with check (bucket_id = 'design-proofs' and (public.has_perm('design.manage') or public.has_perm('events.manage')));
create policy "documents clients lecture" on storage.objects for select to authenticated
  using (bucket_id = 'client-docs' and public.has_perm('finance.view'));
create policy "documents clients depot" on storage.objects for insert to authenticated
  with check (bucket_id = 'client-docs' and public.has_perm('finance.view'));

-- Équipe : prénoms et fonctions corrigés (27 nov)
update public.employees set first_name = 'Douae', job_title = 'Commerciale & chargée installation' where first_name in ('Cédoua', 'Doha');
update public.employees set first_name = 'Moustafa', job_title = 'Infographiste · machiniste' where first_name = 'Mustapha';
update public.employees set first_name = 'Siham', job_title = 'Infographiste · machiniste' where first_name = 'Sihem';
update public.employees set job_title = 'Infographiste · machiniste' where first_name = 'Khaoula';
insert into public.employees (first_name, job_title, department_id, role, schedule_id)
select v.fn, v.jt, (select id from public.departments where code = 'COM'), 'manager', (select id from public.work_schedules where is_default limit 1)
from (values ('Ghita', 'Cheffe de projet'), ('Sara', 'Gérante')) as v(fn, jt)
where not exists (select 1 from public.employees e where e.first_name = v.fn);

-- ==================== 20261127000011_societe_fournisseurs.sql ====================
-- =====================================================================
-- BOHEMIA OS : en-tête des devis et factures + coordonnées bancaires
-- des fournisseurs (lisibles par la Direction et la commerciale seulement).
-- Les données réelles (coordonnées, RIB) ne sont PAS dans le code :
-- elles se saisissent dans l'application (Paramètres, fiche fournisseur).
-- =====================================================================

alter table public.company_settings
  add column if not exists website text,
  add column if not exists signatory text;

create table if not exists public.supplier_bank (
  supplier_id uuid primary key references public.suppliers (id) on delete cascade,
  bank_name text,
  rib text check (rib is null or rib ~ '^[0-9 ]{10,40}$'),
  payment_mode text not null default 'virement' check (payment_mode in ('virement', 'especes', 'cheque', 'mixte')),
  invoices_ttc boolean not null default true,   -- le fournisseur nous remet une facture TTC
  updated_at timestamptz not null default now()
);
alter table public.supplier_bank enable row level security;
drop policy if exists supbank_all on public.supplier_bank;
create policy supbank_all on public.supplier_bank for all to authenticated
  using (public.has_perm('finance.view')) with check (public.has_perm('finance.view'));
drop trigger if exists t_touch on public.supplier_bank;
create trigger t_touch before update on public.supplier_bank for each row execute function public.touch_updated_at();
drop trigger if exists t_audit on public.supplier_bank;
create trigger t_audit after insert or update or delete on public.supplier_bank for each row execute function public.audit_trigger();

-- ==================== 20261127000012_factures_fournisseurs_tva.sql ====================
-- =====================================================================
-- BOHEMIA OS : factures fournisseurs (n°, date, TVA) pour la rubrique TVA
-- (TVA collectée sur nos factures − TVA payée aux fournisseurs).
-- Les montants des dépenses restent saisis en TTC (amount_mad).
-- =====================================================================
alter table public.expenses
  add column if not exists invoice_number text,
  add column if not exists invoice_date date,
  add column if not exists vat_rate numeric(5, 2) not null default 0 check (vat_rate >= 0 and vat_rate <= 100);

create index if not exists expenses_supplier_idx on public.expenses (supplier_id);
create index if not exists expenses_invoice_date_idx on public.expenses (invoice_date);

-- Justificatif de paiement (capture du virement, reçu…)
alter table public.expenses add column if not exists proof_path text;
alter table public.payments add column if not exists proof_path text;

-- ==================== 20261127000013_terrain_bilingue.sql ====================
-- =====================================================================
-- BOHEMIA OS : écrans terrain (chauffeur, dépôt, installation), bilingues
-- - langue choisie par personne (fr / ar)
-- - codes articles et libellé arabe facultatif
-- - horaires et consignes de terrain sur l'événement
-- - documents terrain : BL, facture remise, photos d'installation, problèmes, manques
-- =====================================================================

alter table public.employees add column if not exists lang text not null default 'fr' check (lang in ('fr', 'ar'));

alter table public.stock_items
  add column if not exists code text,
  add column if not exists name_ar text;
create unique index if not exists stock_items_code_uq on public.stock_items (upper(code)) where code is not null;

alter table public.event_items add column if not exists finish text;   -- finition / couleur demandée

alter table public.events
  add column if not exists load_at timestamptz,               -- heure de chargement au dépôt
  add column if not exists access_notes text,                 -- accès camion, étage, ascenseur, électricité…
  add column if not exists site_contact_name text,
  add column if not exists site_contact_phone text,
  add column if not exists delivered_at timestamptz,
  add column if not exists delivered_by uuid references public.employees (id) on delete set null,
  add column if not exists invoice_handed_at timestamptz,
  add column if not exists invoice_handed_by uuid references public.employees (id) on delete set null;

-- Qui peut agir sur le terrain pour un événement : équipe de l'événement, dépôt, gestion des événements
create or replace function public.can_field(p_event uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.can_move_stock() or public.has_perm('events.manage')
    or exists (select 1 from public.event_team t where t.event_id = p_event and t.employee_id = public.current_employee_id())
$$;

create table if not exists public.field_docs (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  kind text not null check (kind in ('bl', 'facture', 'photo_installation', 'probleme', 'manque', 'abime')),
  file_path text,
  note text,
  item_id uuid references public.stock_items (id) on delete set null,
  qty int check (qty is null or qty > 0),
  client_uid text unique,            -- identifiant créé par le téléphone : un renvoi après coupure ne crée pas de doublon
  created_by uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now()
);
create index if not exists field_docs_event_idx on public.field_docs (event_id, created_at desc);
alter table public.field_docs enable row level security;
drop policy if exists fdocs_read on public.field_docs;
create policy fdocs_read on public.field_docs for select to authenticated using (true);
drop policy if exists fdocs_insert on public.field_docs;
create policy fdocs_insert on public.field_docs for insert to authenticated
  with check (public.can_field(event_id) and created_by = public.current_employee_id());
drop trigger if exists t_audit on public.field_docs;
create trigger t_audit after insert or update or delete on public.field_docs for each row execute function public.audit_trigger();

-- Alerte : un manque, un article abîmé ou un problème prévient le responsable de l'événement, la direction et le dépôt
create or replace function public.field_docs_after()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_to uuid;
  v_ev text;
  v_item text;
  v_title text;
begin
  if new.kind not in ('manque', 'abime', 'probleme') then return new; end if;
  select name into v_ev from public.events where id = new.event_id;
  select name into v_item from public.stock_items where id = new.item_id;
  v_title := case new.kind
    when 'manque' then 'Il manque ' || coalesce(new.qty, 1) || ' × ' || coalesce(v_item, 'article')
    when 'abime' then 'Article abîmé : ' || coalesce(v_item, 'article')
    else 'Problème signalé' end;
  for v_to in
    select distinct x from (
      select manager_id as x from public.events where id = new.event_id
      union select e.id from public.employees e left join public.departments d on d.id = e.department_id
        where e.status = 'actif' and (e.role = 'admin' or (d.code = 'DEP' and new.kind <> 'probleme'))
    ) s where x is not null and x <> coalesce(new.created_by, '00000000-0000-0000-0000-000000000000'::uuid)
  loop
    perform public.notify(v_to, 'terrain', v_title || ' — ' || coalesce(v_ev, ''), coalesce(new.note, ''), '/evenements/' || new.event_id, 'terrain:' || new.id);
  end loop;
  return new;
end $$;
drop trigger if exists t_after on public.field_docs;
create trigger t_after after insert on public.field_docs for each row execute function public.field_docs_after();

-- Livraison confirmée / facture remise (chauffeur)
create or replace function public.field_mark(p_event uuid, p_what text, p_value boolean default true)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.can_field(p_event) then raise exception 'Permission refusée'; end if;
  if p_what = 'livre' then
    update public.events set delivered_at = case when p_value then now() end,
      delivered_by = case when p_value then public.current_employee_id() end where id = p_event;
  elsif p_what = 'facture' then
    update public.events set invoice_handed_at = case when p_value then now() end,
      invoice_handed_by = case when p_value then public.current_employee_id() end where id = p_event;
  else
    raise exception 'Action invalide';
  end if;
end $$;

-- Chaque personne choisit sa langue
create or replace function public.set_my_lang(p_lang text)
returns void language sql security definer set search_path = public as $$
  update public.employees set lang = p_lang where id = public.current_employee_id() and p_lang in ('fr', 'ar')
$$;

revoke execute on function public.can_field(uuid) from public, anon;
revoke execute on function public.field_mark(uuid, text, boolean) from public, anon;
revoke execute on function public.set_my_lang(text) from public, anon;
grant execute on function public.can_field(uuid) to authenticated;
grant execute on function public.field_mark(uuid, text, boolean) to authenticated;
grant execute on function public.set_my_lang(text) to authenticated;

-- Stockage privé des photos terrain
insert into storage.buckets (id, name, public, file_size_limit) values ('field-docs', 'field-docs', false, 15728640)
on conflict (id) do nothing;
drop policy if exists "terrain lecture" on storage.objects;
create policy "terrain lecture" on storage.objects for select to authenticated using (bucket_id = 'field-docs');
drop policy if exists "terrain depot" on storage.objects;
create policy "terrain depot" on storage.objects for insert to authenticated with check (bucket_id = 'field-docs');

-- ==================== 20261128000014_fiche_evenement.sql ====================
-- =====================================================================
-- BOHEMIA OS : fiche événement complète
-- - nombre de personnes (invités)
-- - matériaux à acheter / fabriquer (bois, plexi, vinyle, tissu…)
-- - finition / couleur demandée par article réservé
-- =====================================================================

alter table public.events add column if not exists guests int check (guests is null or guests >= 0);

create table if not exists public.event_materials (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  label text not null check (length(trim(label)) > 0),     -- ex. Plexi blanc 3 mm
  qty numeric(10, 2) check (qty is null or qty > 0),
  unit text,                                               -- m², plaques, mètres, rouleaux…
  note text,                                               -- pour quoi : arche, panneau de bienvenue…
  created_by uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now()
);
create index if not exists event_materials_event_idx on public.event_materials (event_id, created_at);
alter table public.event_materials enable row level security;
drop policy if exists emat_read on public.event_materials;
create policy emat_read on public.event_materials for select to authenticated using (true);
drop policy if exists emat_write on public.event_materials;
create policy emat_write on public.event_materials for all to authenticated
  using (public.has_perm('events.manage') or public.can_move_stock())
  with check (public.has_perm('events.manage') or public.can_move_stock());
drop trigger if exists t_audit on public.event_materials;
create trigger t_audit after insert or update or delete on public.event_materials for each row execute function public.audit_trigger();

-- Finition demandée sur un article réservé (doré, blanc mat…)
create or replace function public.stock_set_finish(p_line uuid, p_finish text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.can_move_stock() or public.has_perm('events.manage')) then raise exception 'Permission refusée'; end if;
  update public.event_items set finish = nullif(trim(p_finish), '') where id = p_line;
end $$;
revoke execute on function public.stock_set_finish(uuid, text) from public, anon;
grant execute on function public.stock_set_finish(uuid, text) to authenticated;

-- ==================== 20261128000015_equipe_inspirations_calcul.sql ====================
-- =====================================================================
-- BOHEMIA OS : livraison « fiche événement »
-- - équipe affectée (rôle, mission, horaires, renfort externe, responsable)
-- - inspirations (galerie, photo de couverture) et aperçu des designs PDF
-- - matériel : zone de pose, photo de référence, réservation groupée sûre
-- - stock : sous-catégories
-- - calcul : affichage HT / TTC par type de client
-- =====================================================================

-- ---------------------------------------------------------------- Équipe
create table if not exists public.event_assignments (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  employee_id uuid references public.employees (id) on delete cascade,
  external_name text,                    -- renfort externe
  external_phone text,
  role text not null check (role in ('commercial', 'infographiste', 'atelier', 'magasinier', 'chauffeur', 'installateur', 'responsable')),
  mission text,                          -- ex. Chargement, Livraison, Montage, Démontage
  start_at timestamptz,
  end_at timestamptz,
  is_lead boolean not null default false,
  created_by uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now(),
  constraint assign_who check (employee_id is not null or length(trim(coalesce(external_name, ''))) > 0),
  constraint assign_times check (start_at is null or end_at is null or end_at > start_at)
);
create index if not exists event_assignments_event_idx on public.event_assignments (event_id);
create index if not exists event_assignments_emp_idx on public.event_assignments (employee_id, start_at);
alter table public.event_assignments enable row level security;
drop policy if exists assign_read on public.event_assignments;
create policy assign_read on public.event_assignments for select to authenticated using (true);
drop policy if exists assign_write on public.event_assignments;
create policy assign_write on public.event_assignments for all to authenticated
  using (public.has_perm('events.manage')) with check (public.has_perm('events.manage'));
drop trigger if exists t_audit on public.event_assignments;
create trigger t_audit after insert or update or delete on public.event_assignments for each row execute function public.audit_trigger();

-- Garde l'équipe de l'événement à jour (droits terrain), le responsable principal, et prévient la personne
create or replace function public.event_assignments_after()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_ev public.events;
begin
  if tg_op = 'DELETE' then
    if old.employee_id is not null and not exists (select 1 from public.event_assignments where event_id = old.event_id and employee_id = old.employee_id) then
      delete from public.event_team where event_id = old.event_id and employee_id = old.employee_id;
    end if;
    return old;
  end if;
  if new.employee_id is not null then
    insert into public.event_team (event_id, employee_id, role_label) values (new.event_id, new.employee_id, new.role)
    on conflict (event_id, employee_id) do nothing;
  end if;
  if new.is_lead then
    update public.event_assignments set is_lead = false where event_id = new.event_id and id <> new.id and is_lead;
    if new.employee_id is not null then update public.events set manager_id = new.employee_id where id = new.event_id; end if;
  end if;
  if tg_op = 'INSERT' and new.created_by is not null and new.employee_id is not null and new.employee_id <> coalesce(public.current_employee_id(), '00000000-0000-0000-0000-000000000000'::uuid) then
    select * into v_ev from public.events where id = new.event_id;
    perform public.notify(new.employee_id, 'mission',
      'Nouvelle mission : ' || coalesce(new.mission, new.role) || ' — ' || v_ev.name,
      coalesce(to_char(new.start_at at time zone 'Africa/Casablanca', 'DD/MM HH24:MI'), to_char(v_ev.event_date, 'DD/MM')) || coalesce(' · ' || v_ev.address, ''),
      '/evenements/' || new.event_id || '/fiche', 'mission:' || new.id);
  end if;
  return new;
end $$;
drop trigger if exists t_after on public.event_assignments;
create trigger t_after after insert or update or delete on public.event_assignments for each row execute function public.event_assignments_after();

-- Les membres déjà dans l'équipe deviennent des affectations (rôle deviné, à corriger si besoin)
insert into public.event_assignments (event_id, employee_id, role, mission)
select t.event_id, t.employee_id,
  case
    when t.role_label ilike '%chauff%' or t.role_label ilike '%livr%' then 'chauffeur'
    when t.role_label ilike '%magas%' or t.role_label ilike '%dép%' or t.role_label ilike '%dep%' then 'magasinier'
    when t.role_label ilike '%infog%' or t.role_label ilike '%graph%' then 'infographiste'
    when t.role_label ilike '%atel%' then 'atelier'
    when t.role_label ilike '%commerc%' then 'commercial'
    when t.role_label ilike '%respons%' then 'responsable'
    else 'installateur' end,
  t.role_label
from public.event_team t
where not exists (select 1 from public.event_assignments a where a.event_id = t.event_id and a.employee_id = t.employee_id);

-- ---------------------------------------------------------------- Design et inspirations
alter table public.design_proofs add column if not exists preview_path text;   -- image de la 1re page d'un PDF

create table if not exists public.event_inspirations (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  file_path text not null,
  caption text,
  is_cover boolean not null default false,
  on_sheet boolean not null default true,     -- reprise sur la fiche technique
  created_by uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now()
);
create index if not exists event_inspirations_event_idx on public.event_inspirations (event_id, created_at);
alter table public.event_inspirations enable row level security;
drop policy if exists insp_read on public.event_inspirations;
create policy insp_read on public.event_inspirations for select to authenticated using (true);
drop policy if exists insp_write on public.event_inspirations;
create policy insp_write on public.event_inspirations for all to authenticated
  using (public.has_perm('events.manage') or public.has_perm('design.manage'))
  with check (public.has_perm('events.manage') or public.has_perm('design.manage'));

-- ---------------------------------------------------------------- Matériel
alter table public.event_items
  add column if not exists zone text,                 -- zone de pose : entrée, scène, coin photo…
  add column if not exists ref_photo_path text;       -- photo de référence

-- Les dates de chargement comptent dans le créneau de l'événement
create or replace function public.event_span(p_event uuid, out d_from date, out d_to date)
language sql stable security definer set search_path = public as $$
  select least(coalesce((load_at at time zone 'Africa/Casablanca')::date, event_date - 1),
               coalesce((delivery_at at time zone 'Africa/Casablanca')::date, event_date - 1)),
         coalesce((teardown_at at time zone 'Africa/Casablanca')::date, event_date + 1)
  from public.events where id = p_event
$$;

-- Réserver plusieurs articles d'un coup : tout ou rien, avec verrou pour qu'une pièce ne soit jamais réservée deux fois.
-- p_lines = [{"item_id": "...", "qty": 2, "finish": "doré", "zone": "entrée", "note": "...", "ref_photo_path": "..."}]
create or replace function public.stock_reserve_many(p_event uuid, p_lines jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare
  l jsonb;
  v_item uuid;
  v_qty int;
  v_avail int;
  v_name text;
  n int := 0;
begin
  if not public.can_move_stock() then raise exception 'Permission refusée'; end if;
  if jsonb_typeof(p_lines) <> 'array' then raise exception 'Liste invalide'; end if;
  -- verrous dans un ordre fixe : deux personnes qui réservent en même temps passent l'une après l'autre
  perform 1 from public.stock_items where id in (select (x->>'item_id')::uuid from jsonb_array_elements(p_lines) x) order by id for update;
  for l in select * from jsonb_array_elements(p_lines) loop
    v_item := (l->>'item_id')::uuid;
    v_qty := (l->>'qty')::int;
    if v_qty is null or v_qty <= 0 then raise exception 'Quantité invalide'; end if;
    select name into v_name from public.stock_items where id = v_item;
    if v_name is null then raise exception 'Article introuvable'; end if;
    if exists (select 1 from public.event_items where event_id = p_event and item_id = v_item and status <> 'reserve') then
      raise exception '« % » est déjà préparé ou chargé : modifiez-le au dépôt', v_name;
    end if;
    v_avail := public.stock_available(v_item, p_event);
    if v_qty > v_avail then
      raise exception 'Pas assez de « % » à ces dates : % disponible(s)', v_name, v_avail;
    end if;
    insert into public.event_items (event_id, item_id, qty, note, finish, zone, ref_photo_path, created_by)
    values (p_event, v_item, v_qty, nullif(trim(l->>'note'), ''), nullif(trim(l->>'finish'), ''), nullif(trim(l->>'zone'), ''), nullif(l->>'ref_photo_path', ''), public.current_employee_id())
    on conflict (event_id, item_id) do update set qty = excluded.qty,
      note = coalesce(excluded.note, public.event_items.note), finish = coalesce(excluded.finish, public.event_items.finish),
      zone = coalesce(excluded.zone, public.event_items.zone), ref_photo_path = coalesce(excluded.ref_photo_path, public.event_items.ref_photo_path);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.stock_reserve_many(uuid, jsonb) from public, anon;
grant execute on function public.stock_reserve_many(uuid, jsonb) to authenticated;

-- Modifier les consignes d'une ligne (finition, zone, photo de référence)
create or replace function public.stock_line_details(p_line uuid, p_finish text, p_zone text, p_ref_photo text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.can_move_stock() or public.has_perm('events.manage')) then raise exception 'Permission refusée'; end if;
  update public.event_items set finish = nullif(trim(p_finish), ''), zone = nullif(trim(p_zone), ''),
    ref_photo_path = coalesce(nullif(p_ref_photo, ''), ref_photo_path) where id = p_line;
end $$;
revoke execute on function public.stock_line_details(uuid, text, text, text) from public, anon;
grant execute on function public.stock_line_details(uuid, text, text, text) to authenticated;

-- ---------------------------------------------------------------- Stock : sous-catégories
alter table public.stock_categories add column if not exists parent_id uuid references public.stock_categories (id) on delete set null;

-- ---------------------------------------------------------------- Calcul : HT ou TTC selon le type de client
alter table public.company_settings add column if not exists ttc_client_kinds text[] not null default '{entreprise}';

-- ==================== 20261128000016_design_stock_agenda.sql ====================
-- BOHEMIA OS : design validé deux fois, panneaux (forme, matière), couleur et vinyle par ligne, manques notés.
-- Peut être relancé sans risque.

-- ---------------------------------------------------------------- Design : deux validations par version
-- 1) « Validé par l'infographiste » : nom + date
-- 2) « Approuvé par la cliente » : statut « valide » + date (decided_at) + preuve d'accord (photo, capture WhatsApp…)
alter table public.design_proofs add column if not exists graphic_ok_at timestamptz;
alter table public.design_proofs add column if not exists graphic_ok_by uuid references public.employees (id) on delete set null;
alter table public.design_proofs add column if not exists client_proof_path text;

create or replace function public.proof_graphic_ok(p_proof uuid, p_ok boolean default true)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.has_perm('design.manage') or public.has_perm('events.manage')) then raise exception 'Permission refusée'; end if;
  update public.design_proofs
     set graphic_ok_at = case when p_ok then now() end,
         graphic_ok_by = case when p_ok then public.current_employee_id() end
   where id = p_proof and status <> 'annule';
  if not found then raise exception 'Design introuvable'; end if;
end $$;
revoke execute on function public.proof_graphic_ok(uuid, boolean) from public, anon;
grant execute on function public.proof_graphic_ok(uuid, boolean) to authenticated;

-- Le nom de l'infographiste et la date ne se tapent pas à la main : seulement via la fonction
create or replace function public.proof_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user = 'authenticated' and new.status is distinct from old.status and new.status <> 'annule' then
    raise exception 'Utilisez les boutons Validé / À modifier';
  end if;
  if current_user = 'authenticated' and new.share_token is distinct from old.share_token then
    raise exception 'Lien non modifiable';
  end if;
  if current_user = 'authenticated' and (new.graphic_ok_at is distinct from old.graphic_ok_at or new.graphic_ok_by is distinct from old.graphic_ok_by) then
    raise exception 'Utilisez le bouton « Validé par l''infographiste »';
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------- Stock : panneaux
alter table public.stock_items add column if not exists shape text;     -- rond, arche, rectangle…
alter table public.stock_items add column if not exists material text;  -- Forex, MDF, bois…

-- ---------------------------------------------------------------- Lignes : couleur, vinyle, manque
alter table public.event_items add column if not exists color text;
alter table public.event_items add column if not exists vinyl text;
alter table public.event_items add column if not exists qty_short int not null default 0;
alter table public.event_items drop constraint if exists event_items_qty_check;
alter table public.event_items drop constraint if exists event_items_qty_ok;
alter table public.event_items add constraint event_items_qty_ok check (qty >= 0 and qty_short >= 0 and (qty > 0 or qty_short > 0));

-- Réserver plusieurs articles d'un coup. Si "short" est vrai, on réserve ce qui reste et on note le manque.
create or replace function public.stock_reserve_many(p_event uuid, p_lines jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare
  l jsonb;
  v_item uuid;
  v_qty int;
  v_take int;
  v_avail int;
  v_name text;
  n int := 0;
begin
  if not public.can_move_stock() then raise exception 'Permission refusée'; end if;
  if jsonb_typeof(p_lines) <> 'array' then raise exception 'Liste invalide'; end if;
  perform 1 from public.stock_items where id in (select (x->>'item_id')::uuid from jsonb_array_elements(p_lines) x) order by id for update;
  for l in select * from jsonb_array_elements(p_lines) loop
    v_item := (l->>'item_id')::uuid;
    v_qty := (l->>'qty')::int;
    if v_qty is null or v_qty <= 0 then raise exception 'Quantité invalide'; end if;
    select name into v_name from public.stock_items where id = v_item;
    if v_name is null then raise exception 'Article introuvable'; end if;
    if exists (select 1 from public.event_items where event_id = p_event and item_id = v_item and status <> 'reserve') then
      raise exception '« % » est déjà préparé ou chargé : modifiez-le au dépôt', v_name;
    end if;
    v_avail := public.stock_available(v_item, p_event);
    v_take := least(v_qty, greatest(v_avail, 0));
    if v_take < v_qty and coalesce((l->>'short')::boolean, false) is not true then
      raise exception 'Pas assez de « % » à ces dates : % disponible(s)', v_name, v_avail;
    end if;
    insert into public.event_items (event_id, item_id, qty, qty_short, note, finish, zone, color, vinyl, ref_photo_path, created_by)
    values (p_event, v_item, v_take, v_qty - v_take, nullif(trim(l->>'note'), ''), nullif(trim(l->>'finish'), ''), nullif(trim(l->>'zone'), ''),
            nullif(trim(l->>'color'), ''), nullif(trim(l->>'vinyl'), ''), nullif(l->>'ref_photo_path', ''), public.current_employee_id())
    on conflict (event_id, item_id) do update set qty = excluded.qty, qty_short = excluded.qty_short,
      note = coalesce(excluded.note, public.event_items.note), finish = coalesce(excluded.finish, public.event_items.finish),
      zone = coalesce(excluded.zone, public.event_items.zone), color = coalesce(excluded.color, public.event_items.color),
      vinyl = coalesce(excluded.vinyl, public.event_items.vinyl), ref_photo_path = coalesce(excluded.ref_photo_path, public.event_items.ref_photo_path);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.stock_reserve_many(uuid, jsonb) from public, anon;
grant execute on function public.stock_reserve_many(uuid, jsonb) to authenticated;

-- Consignes d'une ligne : finition, zone, couleur, vinyle, photo de référence
drop function if exists public.stock_line_details(uuid, text, text, text);
create or replace function public.stock_line_details(p_line uuid, p_finish text, p_zone text, p_ref_photo text default null, p_color text default null, p_vinyl text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.can_move_stock() or public.has_perm('events.manage')) then raise exception 'Permission refusée'; end if;
  update public.event_items set finish = nullif(trim(p_finish), ''), zone = nullif(trim(p_zone), ''),
    color = nullif(trim(p_color), ''), vinyl = nullif(trim(p_vinyl), ''),
    ref_photo_path = coalesce(nullif(p_ref_photo, ''), ref_photo_path) where id = p_line;
end $$;
revoke execute on function public.stock_line_details(uuid, text, text, text, text, text) from public, anon;
grant execute on function public.stock_line_details(uuid, text, text, text, text, text) to authenticated;

-- ---------------------------------------------------------------- Agenda partagé : rendez-vous, appels, notes, rappels
-- Tout le monde voit et ajoute. Chacun modifie ou supprime ce qu'il a écrit (la direction : tout). Aucun montant ici.
create table if not exists public.agenda_entries (
  id uuid primary key default gen_random_uuid(),
  day date not null,
  start_time time,
  end_time time,
  kind text not null default 'note' check (kind in ('rdv', 'appel', 'note', 'rappel')),
  title text not null check (length(trim(title)) between 1 and 200),
  details text check (details is null or length(details) <= 2000),
  phone text check (phone is null or length(phone) <= 40),
  event_id uuid references public.events (id) on delete set null,
  created_by uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists agenda_entries_day_idx on public.agenda_entries (day);
alter table public.agenda_entries enable row level security;
drop policy if exists agenda_read on public.agenda_entries;
drop policy if exists agenda_insert on public.agenda_entries;
drop policy if exists agenda_update on public.agenda_entries;
drop policy if exists agenda_delete on public.agenda_entries;
create policy agenda_read on public.agenda_entries for select to authenticated using (public.current_employee_id() is not null);
create policy agenda_insert on public.agenda_entries for insert to authenticated
  with check (public.current_employee_id() is not null and created_by = public.current_employee_id());
create policy agenda_update on public.agenda_entries for update to authenticated
  using (created_by = public.current_employee_id() or public.is_admin())
  with check (created_by = public.current_employee_id() or public.is_admin());
create policy agenda_delete on public.agenda_entries for delete to authenticated
  using (created_by = public.current_employee_id() or public.is_admin());
drop trigger if exists t_touch on public.agenda_entries;
create trigger t_touch before update on public.agenda_entries for each row execute function public.touch_updated_at();
grant select, insert, update, delete on public.agenda_entries to authenticated;

-- ==================== 20261129000017_prestataires_articles.sql ====================
-- =====================================================================
-- BOHEMIA OS : articles des prestataires et commande par événement
-- - supplier_products : ce que propose chaque prestataire (cake design, pop-cakes…)
-- - supplier_product_prices : prix d'achat et prix de vente (Direction / finance seulement)
-- - event_service_lines : ce qu'on prend chez lui pour un événement (sans prix : visible par l'équipe)
-- - event_service_line_prices : prix figés au moment du choix (finance seulement), remplis automatiquement
-- Rejouable sans risque.
-- =====================================================================

create table if not exists public.supplier_products (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.suppliers (id) on delete cascade,
  category text,                                   -- Cake design, Stand food, Traiteur, Animation, Structure…
  name text not null check (length(trim(name)) > 0),
  unit text not null default 'pièce',              -- pièce, personne, forfait, heure…
  is_active boolean not null default true,
  sort_order int not null default 0,
  created_by uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now()
);
create index if not exists supplier_products_supplier_idx on public.supplier_products (supplier_id, sort_order, name);
alter table public.supplier_products enable row level security;
drop policy if exists sprod_read on public.supplier_products;
create policy sprod_read on public.supplier_products for select to authenticated using (true);
drop policy if exists sprod_write on public.supplier_products;
create policy sprod_write on public.supplier_products for all to authenticated
  using (public.has_perm('suppliers.manage') or public.has_perm('finance.view'))
  with check (public.has_perm('suppliers.manage') or public.has_perm('finance.view'));
drop trigger if exists t_audit on public.supplier_products;
create trigger t_audit after insert or update or delete on public.supplier_products for each row execute function public.audit_trigger();

create table if not exists public.supplier_product_prices (
  product_id uuid primary key references public.supplier_products (id) on delete cascade,
  cost_mad numeric(12, 2) check (cost_mad is null or cost_mad >= 0),    -- ce que le prestataire nous facture
  price_mad numeric(12, 2) check (price_mad is null or price_mad >= 0), -- ce qu'on revend au client
  updated_at timestamptz not null default now()
);
alter table public.supplier_product_prices enable row level security;
drop policy if exists sprice_all on public.supplier_product_prices;
create policy sprice_all on public.supplier_product_prices for all to authenticated
  using (public.has_perm('finance.view')) with check (public.has_perm('finance.view'));
drop trigger if exists t_audit on public.supplier_product_prices;
create trigger t_audit after insert or update or delete on public.supplier_product_prices for each row execute function public.audit_trigger();

create table if not exists public.event_service_lines (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  service_id uuid not null references public.event_services (id) on delete cascade,
  product_id uuid references public.supplier_products (id) on delete set null,
  label text not null check (length(trim(label)) > 0),
  qty numeric(10, 2) not null check (qty > 0),
  unit text,
  note text,
  created_by uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now()
);
create index if not exists event_service_lines_service_idx on public.event_service_lines (service_id, created_at);
create index if not exists event_service_lines_event_idx on public.event_service_lines (event_id);
alter table public.event_service_lines enable row level security;
drop policy if exists esl_read on public.event_service_lines;
create policy esl_read on public.event_service_lines for select to authenticated using (true);
drop policy if exists esl_write on public.event_service_lines;
create policy esl_write on public.event_service_lines for all to authenticated
  using (public.has_perm('events.manage') or public.has_perm('suppliers.manage'))
  with check (public.has_perm('events.manage') or public.has_perm('suppliers.manage'));
drop trigger if exists t_audit on public.event_service_lines;
create trigger t_audit after insert or update or delete on public.event_service_lines for each row execute function public.audit_trigger();

create table if not exists public.event_service_line_prices (
  line_id uuid primary key references public.event_service_lines (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  unit_cost numeric(12, 2),
  unit_price numeric(12, 2)
);
create index if not exists eslp_event_idx on public.event_service_line_prices (event_id);
alter table public.event_service_line_prices enable row level security;
drop policy if exists eslp_all on public.event_service_line_prices;
create policy eslp_all on public.event_service_line_prices for all to authenticated
  using (public.has_perm('finance.view')) with check (public.has_perm('finance.view'));

-- Prix figés automatiquement quand un article est ajouté (même par quelqu'un qui ne voit pas les prix)
create or replace function public.esl_copy_prices()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.product_id is not null then
    insert into public.event_service_line_prices (line_id, event_id, unit_cost, unit_price)
    select new.id, new.event_id, p.cost_mad, p.price_mad from public.supplier_product_prices p where p.product_id = new.product_id
    on conflict (line_id) do nothing;
  end if;
  return new;
end $$;
revoke execute on function public.esl_copy_prices() from public, anon;
drop trigger if exists t_esl_prices on public.event_service_lines;
create trigger t_esl_prices after insert on public.event_service_lines for each row execute function public.esl_copy_prices();

-- ==================== 20261129000018_commandes_impression.sql ====================
-- =====================================================================
-- BOHEMIA OS : commandes d'impression par événement (BLM Print, imprimeries…)
-- - print_orders : une commande (imprimerie, statut, date souhaitée, n° BC-AAAA-0001)
-- - print_order_lines : support (vinyle, bâche, forex…), dimensions, quantité, mètres de vinyle
-- - print_order_files : fichiers à envoyer à l'imprimerie (PDF, images), avec aperçu
-- - print_order_prices : prix convenu HT (Direction / finance seulement)
-- Rejouable sans risque.
-- =====================================================================

create or replace function public.can_order_print()
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_perm('events.manage') or public.has_perm('design.manage') or public.has_perm('purchases.manage')
$$;
revoke execute on function public.can_order_print() from public, anon;
grant execute on function public.can_order_print() to authenticated;

create table if not exists public.print_orders (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  supplier_id uuid references public.suppliers (id) on delete set null,
  number text unique,
  title text,
  status text not null default 'a_preparer' check (status in ('a_preparer', 'envoye', 'pret', 'recupere', 'annule')),
  needed_by date,
  notes text,
  created_by uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists print_orders_event_idx on public.print_orders (event_id, created_at);

create or replace function public.print_order_number()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.number is null then new.number := public.next_doc_number('BC'); end if;
  return new;
end $$;
revoke execute on function public.print_order_number() from public, anon;
drop trigger if exists t_print_number on public.print_orders;
create trigger t_print_number before insert on public.print_orders for each row execute function public.print_order_number();
drop trigger if exists t_touch on public.print_orders;
create trigger t_touch before update on public.print_orders for each row execute function public.touch_updated_at();

create table if not exists public.print_order_lines (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.print_orders (id) on delete cascade,
  support text not null check (length(trim(support)) > 0),   -- Vinyle imprimé, Vinyle découpé, Bâche, Forex…
  finish text,                                                -- laminé mat, contrecollé, découpe à la forme…
  width_cm numeric(8, 1) check (width_cm is null or width_cm > 0),
  height_cm numeric(8, 1) check (height_cm is null or height_cm > 0),
  qty int not null default 1 check (qty > 0),
  meters numeric(8, 2) check (meters is null or meters >= 0), -- mètres de vinyle à imprimer
  note text,
  sort_order int not null default 0
);
create index if not exists print_order_lines_order_idx on public.print_order_lines (order_id, sort_order);

create table if not exists public.print_order_files (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.print_orders (id) on delete cascade,
  path text not null,
  preview_path text,
  name text,
  created_by uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now()
);
create index if not exists print_order_files_order_idx on public.print_order_files (order_id, created_at);

create table if not exists public.print_order_prices (
  order_id uuid primary key references public.print_orders (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  amount_mad numeric(12, 2) check (amount_mad is null or amount_mad >= 0)
);

alter table public.print_orders enable row level security;
alter table public.print_order_lines enable row level security;
alter table public.print_order_files enable row level security;
alter table public.print_order_prices enable row level security;

drop policy if exists po_read on public.print_orders;
create policy po_read on public.print_orders for select to authenticated using (true);
drop policy if exists po_write on public.print_orders;
create policy po_write on public.print_orders for all to authenticated using (public.can_order_print()) with check (public.can_order_print());

drop policy if exists pol_read on public.print_order_lines;
create policy pol_read on public.print_order_lines for select to authenticated using (true);
drop policy if exists pol_write on public.print_order_lines;
create policy pol_write on public.print_order_lines for all to authenticated using (public.can_order_print()) with check (public.can_order_print());

drop policy if exists pof_read on public.print_order_files;
create policy pof_read on public.print_order_files for select to authenticated using (true);
drop policy if exists pof_write on public.print_order_files;
create policy pof_write on public.print_order_files for all to authenticated using (public.can_order_print()) with check (public.can_order_print());

drop policy if exists pop_all on public.print_order_prices;
create policy pop_all on public.print_order_prices for all to authenticated using (public.has_perm('finance.view')) with check (public.has_perm('finance.view'));

do $$ declare t text; begin
  foreach t in array array['print_orders', 'print_order_lines', 'print_order_files', 'print_order_prices'] loop
    execute format('drop trigger if exists t_audit on public.%I', t);
    execute format('create trigger t_audit after insert or update or delete on public.%I for each row execute function public.audit_trigger()', t);
  end loop;
end $$;

-- Fichiers à imprimer : lisibles par l'équipe, envoyés par ceux qui commandent (30 Mo max par fichier)
insert into storage.buckets (id, name, public, file_size_limit) values ('print-files', 'print-files', false, 31457280)
on conflict (id) do update set file_size_limit = excluded.file_size_limit;
drop policy if exists "impression lecture" on storage.objects;
create policy "impression lecture" on storage.objects for select to authenticated using (bucket_id = 'print-files');
drop policy if exists "impression envoi" on storage.objects;
create policy "impression envoi" on storage.objects for insert to authenticated with check (bucket_id = 'print-files' and public.can_order_print());
drop policy if exists "impression suppression" on storage.objects;
create policy "impression suppression" on storage.objects for delete to authenticated using (bucket_id = 'print-files' and public.can_order_print());

-- ==================== 20261129000019_alertes_evenements.sql ====================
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

-- ==================== 20261129000020_formules.sql ====================
-- =====================================================================
-- BOHEMIA OS : formules toutes prêtes (Bohemia Birthdays) pour faire un devis en 1 clic
-- - formulas : formules anniversaire (prix 10/15/20 enfants + prix par enfant au-delà), animations,
--   gonflables, stands (20 pers. min + supplément), ateliers (par enfant), options.
-- - « Qui s'en occupe » : Bohemia, Romaïsa (cake design), Mouna (gonflables, animation, crêpes)…
-- Prix de vente HT, visibles par la Direction / finance seulement. Rejouable : les prix déjà modifiés ne sont pas écrasés.
-- =====================================================================

create table if not exists public.formulas (
  id uuid primary key default gen_random_uuid(),
  code text unique,
  category text not null,
  name text not null check (length(trim(name)) > 0),
  description text,
  included jsonb not null default '[]'::jsonb,   -- [{section, items[]}]
  pricing jsonb not null default '{}'::jsonb,    -- {mode: paliers|forfait|par_enfant|stand|sur_mesure, …}
  made_by text,                                  -- qui s'en occupe
  supplier_id uuid references public.suppliers (id) on delete set null,
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.formulas enable row level security;
drop policy if exists formulas_all on public.formulas;
create policy formulas_all on public.formulas for all to authenticated
  using (public.has_perm('finance.view')) with check (public.has_perm('finance.view'));
drop trigger if exists t_touch on public.formulas;
create trigger t_touch before update on public.formulas for each row execute function public.touch_updated_at();
drop trigger if exists t_audit on public.formulas;
create trigger t_audit after insert or update or delete on public.formulas for each row execute function public.audit_trigger();

insert into public.formulas (code, category, name, description, included, pricing, made_by, sort_order) values
('bb-sparkle', 'Formules anniversaire', 'Simple Sparkle', '10, 15 ou 20 enfants ; au-delà de 20 : 320 DH par enfant en plus. Durée 4 h. Thème au choix.', '[{"section": "Décor (Bohemia)", "items": ["1 backdrop imprimé sur forex + 1 figurine", "Prénom personnalisé", "Arche de ballons sur un côté, aux couleurs du thème", "Welcome board (pancarte + chevalet)"]}, {"section": "Tables (Bohemia)", "items": ["2 tables à gâteau, cylindriques ou cubiques", "1 support à gâteau"]}, {"section": "Gâteau et douceurs (Romaïsa)", "items": ["Cake design à thème, bougie + flamme", "Pop cakes", "Sablés"]}, {"section": "Papeterie personnalisée (Bohemia), 1 par enfant", "items": ["Assiette", "Gobelet", "Set de couverts", "Boîte surprise 3D", "Boîte à pop-corn", "Petite bouteille d''eau personnalisée (ou sticker)", "Mini topper cake"]}]'::jsonb, '{"mode": "paliers", "prices": {"10": 6400, "15": 7200, "20": 7990}, "extra": 320}'::jsonb, 'Bohemia + Romaïsa (cake design)', 1),
('bb-estrade-sparkle', 'Options', 'Estrade 10 cm 2 m × 1 m (Simple Sparkle)', 'Longueur du setup, moquette couleur du thème.', '[]'::jsonb, '{"mode": "forfait", "price": 800}'::jsonb, 'Bohemia', 50),
('bb-midway', 'Formules anniversaire', 'Happy Midway', '10, 15 ou 20 enfants ; au-delà de 20 : 430 DH par enfant en plus. Durée 4 h. Thème au choix.', '[{"section": "Décor (Bohemia)", "items": ["2 backdrops imprimés sur forex + 2 figurines", "Prénom personnalisé", "Arche de ballons sur deux côtés, aux couleurs du thème", "Welcome board (pancarte + chevalet)"]}, {"section": "Tables (Bohemia)", "items": ["2 à 3 tables à gâteau, cylindriques ou cubiques", "2 à 3 supports à gâteau"]}, {"section": "Gâteau et douceurs (Romaïsa)", "items": ["Cake design à thème, bougies + flammes", "Pop cakes", "Sablés", "Cupcakes"]}, {"section": "Papeterie personnalisée (Bohemia), 1 par enfant", "items": ["Assiette", "Gobelet", "Set de couverts", "Boîte surprise 3D", "Boîte à pop-corn", "Petite bouteille d''eau personnalisée (ou sticker)", "Mini topper cake"]}]'::jsonb, '{"mode": "paliers", "prices": {"10": 8750, "15": 9700, "20": 10700}, "extra": 430}'::jsonb, 'Bohemia + Romaïsa (cake design)', 2),
('bb-estrade-midway', 'Options', 'Estrade 10 cm 2 m × 4 m (Happy Midway)', 'Longueur du setup, moquette couleur du thème.', '[]'::jsonb, '{"mode": "forfait", "price": 1300}'::jsonb, 'Bohemia', 51),
('bb-prestige', 'Formules anniversaire', 'Prestige Birthday', '10, 15 ou 20 enfants ; au-delà de 20 : 560 DH par enfant en plus. Durée 4 h. Thème au choix.', '[{"section": "Décor (Bohemia)", "items": ["3 backdrops ou plus + 3 à 4 figurines", "Prénom personnalisé en 3D", "Arche de ballons sur deux côtés, aux couleurs du thème", "Photobox 80 × 60 cm à thème", "Chiffre géant lumineux", "Welcome board (pancarte + chevalet)"]}, {"section": "Tables (Bohemia)", "items": ["3 à 4 tables à gâteau, cylindriques ou cubiques", "3 à 4 supports à gâteau"]}, {"section": "Gâteau et douceurs (Romaïsa)", "items": ["Cake design à thème, bougies + flammes + big topper", "Pop cakes", "Sablés", "Cupcakes", "Magnums"]}, {"section": "Papeterie personnalisée (Bohemia), 1 par enfant", "items": ["Assiette", "Gobelet", "Set de couverts", "Boîte surprise 3D", "Boîte à pop-corn", "Petite bouteille d''eau personnalisée (ou sticker)", "Mini topper cake"]}]'::jsonb, '{"mode": "paliers", "prices": {"10": 11600, "15": 12850, "20": 14050}, "extra": 560}'::jsonb, 'Bohemia + Romaïsa (cake design)', 3),
('bb-estrade-prestige', 'Options', 'Estrade 10 cm 2 m × 6 m (Prestige Birthday)', 'Longueur du setup, moquette couleur du thème.', '[]'::jsonb, '{"mode": "forfait", "price": 2000}'::jsonb, 'Bohemia', 52),
('bb-opt-table', 'Options', 'Table en plus (cylindrique ou cubique)', '', '[]'::jsonb, '{"mode": "forfait", "price": 200}'::jsonb, 'Bohemia', 60),
('bb-opt-chiffre', 'Options', 'Chiffre géant lumineux (par chiffre)', '', '[]'::jsonb, '{"mode": "forfait", "price": 400}'::jsonb, 'Bohemia', 61),
('bb-opt-heure', 'Options', 'Heure en plus (au-delà de 4 h)', '', '[]'::jsonb, '{"mode": "forfait", "price": 350}'::jsonb, 'Bohemia', 62),
('bb-opt-assise', 'Options', 'Assise ateliers : table en S + chaises Napoléon (par 10 enfants)', '', '[]'::jsonb, '{"mode": "forfait", "price": 1200}'::jsonb, 'Bohemia', 63),
('bb-opt-support', 'Options', 'Support à gâteau en plus', '', '[]'::jsonb, '{"mode": "forfait", "price": 50}'::jsonb, 'Bohemia', 64),
('bb-opt-casse', 'Options', 'Caution casse', '', '[]'::jsonb, '{"mode": "forfait", "price": 500}'::jsonb, 'Bohemia', 65),
('bb-surmesure', 'Formules anniversaire', 'Anniversaire sur mesure', 'Sur devis : on ajoute les lignes une par une.', '[]'::jsonb, '{"mode":"sur_mesure"}'::jsonb, 'Bohemia', 9),
('bb-dj', 'Animation', 'Dj sonorisation + animateur (FR/EN)', 'DJ et animateur toute la fête · chorégraphies, danses, tir à la corde, saut en sac, chaises musicales', '[]'::jsonb, '{"mode": "forfait", "price": 3000}'::jsonb, 'Mouna', 101),
('bb-magic', 'Animation', 'Magicien', '1 show de 20 à 30 min', '[]'::jsonb, '{"mode": "forfait", "price": 1100}'::jsonb, 'Mouna', 102),
('bb-makeup', 'Animation', 'Maquilleuse pro', 'Toute la fête · elle apporte sa table et son maquillage', '[]'::jsonb, '{"mode": "forfait", "price": 850}'::jsonb, 'Mouna', 103),
('bb-jdance', 'Animation', 'Just Dance', 'Toute la fête · écran de projection fourni', '[]'::jsonb, '{"mode": "forfait", "price": 800}'::jsonb, 'Mouna', 104),
('bb-karaoke', 'Animation', 'Karaoké', 'Toute la fête · écran de projection et micro fournis', '[]'::jsonb, '{"mode": "forfait", "price": 800}'::jsonb, 'Mouna', 105),
('bb-mascot', 'Animation', 'Mascottes', 'Présente 3 h · vous choisissez la mascotte', '[]'::jsonb, '{"mode": "forfait", "price": 900, "from": true}'::jsonb, 'Mouna', 106),
('bb-giant', 'Animation', 'Homme géant', 'Présent 2 h', '[]'::jsonb, '{"mode": "forfait", "price": 1500}'::jsonb, 'Mouna', 107),
('bb-jongl', 'Animation', 'Jongleurs (3 personnes)', '2 spectacles de 15 min', '[]'::jsonb, '{"mode": "forfait", "price": 3500}'::jsonb, 'Mouna', 108),
('bb-noel', 'Animation', 'Père Noël', 'Présent 3 h', '[]'::jsonb, '{"mode": "forfait", "price": 1200}'::jsonb, 'Mouna', 109),
('bb-noelch', 'Animation', 'Père Noël avec sa chaise', 'Présent 3 h · avec sa chaise pour les photos', '[]'::jsonb, '{"mode": "forfait", "price": 1600}'::jsonb, 'Mouna', 110),
('bb-clown', 'Animation', 'Clown', 'Toute la fête', '[]'::jsonb, '{"mode": "forfait", "price": 850}'::jsonb, 'Mouna', 111),
('bb-percu', 'Animation', 'Groupe percussion', '2 passages de 15 min', '[]'::jsonb, '{"mode": "forfait", "price": 3000}'::jsonb, 'Mouna', 112),
('bb-spider', 'Animation', 'Spider-Man show', 'Show de 20 à 30 min · 2 passages', '[]'::jsonb, '{"mode": "forfait", "price": 1000}'::jsonb, 'Mouna', 113),
('bb-batman', 'Animation', 'Batman', 'Présent 3 h', '[]'::jsonb, '{"mode": "forfait", "price": 900}'::jsonb, 'Mouna', 114),
('bb-bubble', 'Animation', 'Spectacle bulles', '', '[]'::jsonb, '{"mode": "forfait", "price": 2300}'::jsonb, 'Mouna', 115),
('bb-pinv', 'Animation', 'Piñata 50 cm avec bâtonnet', 'Livrée vide, sans remplissage', '[]'::jsonb, '{"mode": "forfait", "price": 400}'::jsonb, 'Mouna', 116),
('bb-chateau', 'Gonflables et jeux', 'Château gonflable blanc ou rose', 'Prix fixe pour la fête. 4 h incluses.', '[]'::jsonb, '{"mode": "forfait", "price": 2000}'::jsonb, 'Mouna', 117),
('bb-toboggan', 'Gonflables et jeux', 'Château gonflable blanc avec toboggan', 'Prix fixe pour la fête. 4 h incluses.', '[]'::jsonb, '{"mode": "forfait", "price": 2500}'::jsonb, 'Mouna', 118),
('bb-parcours', 'Gonflables et jeux', 'Gonflable parcours 5 m × 3 m', 'Prix fixe pour la fête. 4 h incluses.', '[]'::jsonb, '{"mode": "forfait", "price": 1500}'::jsonb, 'Mouna', 119),
('bb-tobcoul', 'Gonflables et jeux', 'Gonflable toboggan couleur', 'Prix fixe pour la fête. 4 h incluses.', '[]'::jsonb, '{"mode": "forfait", "price": 1500}'::jsonb, 'Mouna', 120),
('bb-bhouse', 'Gonflables et jeux', 'Bubble House', 'Prix fixe pour la fête. 4 h incluses.', '[]'::jsonb, '{"mode": "forfait", "price": 2000}'::jsonb, 'Mouna', 121),
('bb-gballon', 'Gonflables et jeux', 'Déco ballons sur le gonflable', 'Prix fixe pour la fête. 4 h incluses.', '[]'::jsonb, '{"mode": "forfait", "price": 500}'::jsonb, 'Mouna', 122),
('bb-tir', 'Gonflables et jeux', 'Tir au but', 'Prix fixe pour la fête. 4 h incluses.', '[]'::jsonb, '{"mode": "forfait", "price": 1000}'::jsonb, 'Mouna', 123),
('bb-basket', 'Gonflables et jeux', 'Basket-ball', 'Prix fixe pour la fête. 4 h incluses.', '[]'::jsonb, '{"mode": "forfait", "price": 950}'::jsonb, 'Mouna', 124),
('bb-tramp', 'Gonflables et jeux', 'Trampoline 1,80 m de diamètre', 'Prix fixe pour la fête. 4 h incluses.', '[]'::jsonb, '{"mode": "forfait", "price": 1200}'::jsonb, 'Mouna', 125),
('bb-popcorn', 'Stands', 'Stand pop-corn', 'Prix pour 20 personnes minimum, puis supplément par personne. 1,5 portion par personne.', '[]'::jsonb, '{"mode": "stand", "base": 1100, "min": 20, "per_pers": 50}'::jsonb, null, 126),
('bb-barbe', 'Stands', 'Stand barbe à papa', 'Prix pour 20 personnes minimum, puis supplément par personne. 1,5 portion par personne.', '[]'::jsonb, '{"mode": "stand", "base": 1100, "min": 20, "per_pers": 50}'::jsonb, null, 127),
('bb-crepe', 'Stands', 'Stand crêpe Nutella', 'Prix pour 20 personnes minimum, puis supplément par personne. 1,5 portion par personne.', '[]'::jsonb, '{"mode": "stand", "base": 2000, "min": 20, "per_pers": 80}'::jsonb, 'Mouna', 128),
('bb-gaufre', 'Stands', 'Stand gaufres', 'Prix pour 20 personnes minimum, puis supplément par personne. 1,5 portion par personne.', '[]'::jsonb, '{"mode": "stand", "base": 2000, "min": 20, "per_pers": 80}'::jsonb, 'Mouna', 129),
('bb-wok', 'Stands', 'Stand wok', 'Prix pour 20 personnes minimum, puis supplément par personne. 1 portion par personne.', '[]'::jsonb, '{"mode": "stand", "base": 2000, "min": 20, "per_pers": 100}'::jsonb, null, 130),
('bb-burger', 'Stands', 'Stand burger', 'Prix pour 20 personnes minimum, puis supplément par personne. 1 portion par personne.', '[]'::jsonb, '{"mode": "stand", "base": 2700, "min": 20, "per_pers": 135}'::jsonb, 'Mehdi', 131),
('bb-chawarma', 'Stands', 'Stand chawarma', 'Prix pour 20 personnes minimum, puis supplément par personne. 1,5 portion par personne.', '[]'::jsonb, '{"mode": "stand", "base": 2400, "min": 20, "per_pers": 120}'::jsonb, 'Mehdi', 132),
('bb-grill', 'Stands', 'Stand grillade', 'Prix pour 20 personnes minimum, puis supplément par personne. 1 portion par personne.', '[]'::jsonb, '{"mode": "stand", "base": 3400, "min": 20, "per_pers": 170}'::jsonb, 'Mehdi', 133),
('bb-sushi', 'Stands', 'Stand sushi', 'Prix pour 20 personnes minimum, puis supplément par personne. 1 portion par personne.', '[]'::jsonb, '{"mode": "stand", "base": 3200, "min": 20, "per_pers": 160}'::jsonb, null, 134),
('bb-poke', 'Stands', 'Stand poké', 'Prix pour 20 personnes minimum, puis supplément par personne. 1 portion par personne.', '[]'::jsonb, '{"mode": "stand", "base": 3400, "min": 20, "per_pers": 170}'::jsonb, null, 135),
('bb-fromage', 'Stands', 'Stand fromagerie', 'Prix pour 20 personnes minimum, puis supplément par personne. 1 portion par personne.', '[]'::jsonb, '{"mode": "stand", "base": 3500, "min": 20, "per_pers": 170}'::jsonb, null, 136),
('bb-tiramisu', 'Stands', 'Stand tiramisu', 'Prix pour 20 personnes minimum, puis supplément par personne. 1 portion par personne.', '[]'::jsonb, '{"mode": "stand", "base": 3400, "min": 20, "per_pers": 170}'::jsonb, null, 137),
('bb-glace', 'Stands', 'Stand glace', 'Prix pour 20 personnes minimum, puis supplément par personne. 1 portion par personne.', '[]'::jsonb, '{"mode": "stand", "base": 3500, "min": 20, "per_pers": 175}'::jsonb, 'Mondolina', 138),
('bb-peau', 'Ateliers créatifs', 'Peinture à l''eau sur papier', 'Prix par enfant · fournitures + 1 animatrice pour 10 enfants + tables basses et coussins dans le thème.', '[]'::jsonb, '{"mode": "par_enfant", "price": 150}'::jsonb, 'Bohemia', 139),
('bb-pacry', 'Ateliers créatifs', 'Peinture acrylique sur toile', 'Prix par enfant · fournitures + 1 animatrice pour 10 enfants + tables basses et coussins dans le thème.', '[]'::jsonb, '{"mode": "par_enfant", "price": 250}'::jsonb, 'Bohemia', 140),
('bb-perlage', 'Ateliers créatifs', 'Perlage', 'Prix par enfant · fournitures + 1 animatrice pour 10 enfants + tables basses et coussins dans le thème.', '[]'::jsonb, '{"mode": "par_enfant", "price": 200}'::jsonb, 'Bohemia', 141),
('bb-recyc', 'Ateliers créatifs', 'Recyclage', 'Prix par enfant · fournitures + 1 animatrice pour 10 enfants + tables basses et coussins dans le thème.', '[]'::jsonb, '{"mode": "par_enfant", "price": 180}'::jsonb, 'Bohemia', 142),
('bb-diy', 'Ateliers créatifs', 'Atelier DIY : casquette ou tote bag (au choix)', 'Prix par enfant · fournitures + 1 animatrice pour 10 enfants + tables basses et coussins dans le thème.', '[]'::jsonb, '{"mode": "par_enfant", "price": 300}'::jsonb, 'Bohemia', 143),
('bb-pbtable', 'Ateliers créatifs', 'Painting board sur table', 'Forfait (location du tableau).', '[]'::jsonb, '{"mode": "forfait", "price": 1500}'::jsonb, 'Bohemia', 144),
('bb-pbmur', 'Ateliers créatifs', 'Painting board sur tableau 1,20 m × 1,60 m', 'Forfait (location du tableau).', '[]'::jsonb, '{"mode": "forfait", "price": 1500}'::jsonb, 'Bohemia', 145)
on conflict (code) do nothing;

-- Rattache le prestataire quand il existe déjà dans « Fournisseurs »
update public.formulas f set supplier_id = s.id
from public.suppliers s
where f.supplier_id is null and f.made_by is not null and f.made_by not like 'Bohemia%'
  and s.name ilike split_part(f.made_by, ' ', 1) || '%';

-- ==================== 20261130000021_prix_prestataires.sql ====================
-- =====================================================================
-- BOHEMIA OS : 3 sortes de prix pour les articles des prestataires
--   fixe      : un prix par pièce (cupcake 10 DH → vendu 25 DH)
--   degressif : prix qui baisse au-delà d'une quantité (cake : 55 DH la part, 50 DH au-delà de 20 parts)
--   sur_devis : pas de prix fixe, on le tape à chaque commande (pièce montée)
-- + le catalogue de Romaïsa (cake design). Rejouable sans risque : ne remplace jamais un prix déjà saisi.
-- =====================================================================

alter table public.supplier_products add column if not exists description text;

alter table public.supplier_product_prices add column if not exists price_mode text not null default 'fixe';
alter table public.supplier_product_prices add column if not exists tier_from numeric(10, 2);
alter table public.supplier_product_prices add column if not exists tier_cost numeric(12, 2);
alter table public.supplier_product_prices add column if not exists tier_price numeric(12, 2);
do $$ begin
  alter table public.supplier_product_prices add constraint spp_mode_chk check (price_mode in ('fixe', 'degressif', 'sur_devis'));
exception when duplicate_object then null; end $$;

-- Prix unitaires d'un article pour une quantité donnée
create or replace function public.product_unit_prices(p_product uuid, p_qty numeric)
returns table (unit_cost numeric, unit_price numeric)
language sql stable security definer set search_path = public as $$
  select
    case when p.price_mode = 'sur_devis' then null
         when p.price_mode = 'degressif' and p.tier_from is not null and p_qty > p.tier_from then coalesce(p.tier_cost, p.cost_mad)
         else p.cost_mad end,
    case when p.price_mode = 'sur_devis' then null
         when p.price_mode = 'degressif' and p.tier_from is not null and p_qty > p.tier_from then coalesce(p.tier_price, p.price_mad)
         else p.price_mad end
  from public.supplier_product_prices p where p.product_id = p_product
$$;
revoke execute on function public.product_unit_prices(uuid, numeric) from public, anon, authenticated;

-- Prix figés à l'ajout ; recalculés si la quantité change (sauf prix libre déjà tapé)
create or replace function public.esl_copy_prices()
returns trigger language plpgsql security definer set search_path = public as $$
declare m text;
begin
  if new.product_id is null then return new; end if;
  select price_mode into m from public.supplier_product_prices where product_id = new.product_id;
  if tg_op = 'INSERT' then
    insert into public.event_service_line_prices (line_id, event_id, unit_cost, unit_price)
    select new.id, new.event_id, x.unit_cost, x.unit_price from public.product_unit_prices(new.product_id, new.qty) x
    on conflict (line_id) do nothing;
  elsif new.qty is distinct from old.qty and coalesce(m, 'fixe') = 'degressif' then
    update public.event_service_line_prices l set unit_cost = x.unit_cost, unit_price = x.unit_price
    from public.product_unit_prices(new.product_id, new.qty) x where l.line_id = new.id;
  end if;
  return new;
end $$;
revoke execute on function public.esl_copy_prices() from public, anon;
drop trigger if exists t_esl_prices on public.event_service_lines;
create trigger t_esl_prices after insert or update of qty on public.event_service_lines for each row execute function public.esl_copy_prices();

-- ---------------------------------------------------------------------
-- Catalogue Romaïsa (cake design) — prix HT
-- ---------------------------------------------------------------------
do $$
declare sid uuid; pid uuid; r record;
begin
  select id into sid from public.suppliers where name ilike 'roma%' order by created_at limit 1;
  if sid is null then
    insert into public.suppliers (name, kind, categories, notes)
    values ('Romaïsa — Cake design', 'prestataire', '{"Cake design"}', 'Gâteaux, mignardises, pyramides.') returning id into sid;
  end if;

  for r in select * from (values
    (1,  'Gâteau cake design (à la part)', 'part', 'fixe'::text, 55::numeric, 95::numeric, 20::numeric, 50::numeric, 95::numeric,
         '10 parts : 1 niveau · 15 parts : 1 niveau, plus haut · 20 parts : 2 niveaux · 30 parts : 2 niveaux, plus haut. Au-delà de 20 parts : 50 DH la part.'),
    (2,  'Pièce montée (plus de 30 parts)', 'pièce', 'sur_devis', null, null, null, null, null, 'Prix décidé avec Romaïsa à chaque fois (40 parts : 3 niveaux…).'),
    (10, 'Cupcake', 'pièce', 'fixe', 10, 25, null, null, null, null),
    (11, 'Sablé', 'pièce', 'fixe', 10, 25, null, null, null, null),
    (12, 'Magnum', 'pièce', 'fixe', 10, 25, null, null, null, null),
    (13, 'Donut', 'pièce', 'fixe', 10, 25, null, null, null, null),
    (14, 'Mini donut', 'pièce', 'fixe', 10, 25, null, null, null, null),
    (15, 'Verrine', 'pièce', 'fixe', 12, 25, null, null, null, null),
    (20, 'Pyramide macaron — petite', 'pièce', 'fixe', 200, 650, null, null, null, null),
    (21, 'Pyramide macaron — moyenne', 'pièce', 'fixe', 250, 850, null, null, null, null),
    (22, 'Pyramide macaron — grande', 'pièce', 'fixe', 350, 950, null, null, null, null),
    (23, 'Pyramide madeleine — petite', 'pièce', 'fixe', 200, 650, null, null, null, null),
    (24, 'Pyramide madeleine — moyenne', 'pièce', 'fixe', 250, 850, null, null, null, null),
    (25, 'Pyramide madeleine — grande', 'pièce', 'fixe', 350, 950, null, null, null, null),
    (26, 'Pyramide chou caramélisé — petite', 'pièce', 'fixe', 200, 650, null, null, null, null),
    (27, 'Pyramide chou caramélisé — moyenne', 'pièce', 'fixe', 250, 850, null, null, null, null),
    (28, 'Pyramide chou caramélisé — grande', 'pièce', 'fixe', 350, 950, null, null, null, null),
    (29, 'Pyramide corne de gazelle enrobée chocolat — petite', 'pièce', 'fixe', 200, 650, null, null, null, null),
    (30, 'Pyramide corne de gazelle enrobée chocolat — moyenne', 'pièce', 'fixe', 250, 850, null, null, null, null),
    (31, 'Pyramide corne de gazelle enrobée chocolat — grande', 'pièce', 'fixe', 350, 950, null, null, null, null)
  ) as v(ord, name, unit, mode, cost, price, tfrom, tcost, tprice, descr) loop
    select id into pid from public.supplier_products where supplier_id = sid and lower(name) = lower(r.name) limit 1;
    if pid is null then
      insert into public.supplier_products (supplier_id, category, name, unit, sort_order, description)
      values (sid, 'Cake design', r.name, r.unit, r.ord, r.descr) returning id into pid;
    end if;
    insert into public.supplier_product_prices (product_id, cost_mad, price_mad, price_mode, tier_from, tier_cost, tier_price)
    values (pid, r.cost, r.price, case when r.ord = 1 then 'degressif' else r.mode end, r.tfrom, r.tcost, r.tprice)
    on conflict (product_id) do nothing;
  end loop;
end $$;

-- ==================== 20261130000022_anniversaires_mouna_ateliers.sql ====================
-- =====================================================================
-- BOHEMIA OS : anniversaires « formule » ou « sur mesure », catalogue de Mouna, ateliers créatifs
-- - events.formula_id / kids : l'anniversaire formule (gâteau + déco) et le nombre d'enfants
-- - formula_packs() : les formules et ce qu'elles contiennent, SANS les prix (pour toute l'équipe)
-- - Mouna : toute l'animation + les gonflables deviennent ses articles (prix de vente repris des formules)
-- - « Bohemia — Ateliers créatifs » : les ateliers, prix par enfant
-- Nécessite les mises à jour « formules » et « prix prestataires ». Rejouable sans risque.
-- =====================================================================

alter table public.events add column if not exists formula_id uuid references public.formulas (id) on delete set null;
alter table public.events add column if not exists kids int check (kids is null or kids > 0);
alter table public.supplier_products add column if not exists formula_code text;

create or replace function public.formula_packs()
returns table (id uuid, code text, name text, description text, included jsonb, made_by text)
language sql stable security definer set search_path = public as $$
  select f.id, f.code, f.name, f.description, f.included, f.made_by from public.formulas f
  where f.category = 'Formules anniversaire' and f.is_active and f.pricing->>'mode' = 'paliers'
  order by f.sort_order, f.name
$$;
revoke execute on function public.formula_packs() from public, anon;
grant execute on function public.formula_packs() to authenticated;

do $$
declare sid uuid; pid uuid; f record; unit text; price numeric;
begin
  -- Mouna : animation + gonflables
  select id into sid from public.suppliers where name ilike 'mouna%' order by created_at limit 1;
  if sid is null then
    insert into public.suppliers (name, kind, categories, notes) values ('Mouna — Animation', 'prestataire', '{Animation,Gonflables}', 'Animation et gonflables.') returning id into sid;
  end if;
  update public.suppliers set categories = (select array(select distinct unnest(categories || '{Animation,Gonflables}'::text[]))) where id = sid;
  for f in select * from public.formulas where category in ('Animation', 'Gonflables et jeux') order by sort_order loop
    select id into pid from public.supplier_products where supplier_id = sid and (formula_code = f.code or lower(name) = lower(f.name)) limit 1;
    if pid is null then
      insert into public.supplier_products (supplier_id, category, name, unit, sort_order, description, formula_code)
      values (sid, case when f.category = 'Animation' then 'Animation' else 'Gonflables' end, f.name, 'forfait', f.sort_order, f.description, f.code)
      returning id into pid;
      insert into public.supplier_product_prices (product_id, cost_mad, price_mad, price_mode)
      values (pid, null, nullif(f.pricing->>'price', '')::numeric, 'fixe') on conflict (product_id) do nothing;
    end if;
  end loop;

  -- Ateliers créatifs (faits par Bohemia)
  select id into sid from public.suppliers where name ilike 'bohemia%atelier%' limit 1;
  if sid is null then
    insert into public.suppliers (name, kind, categories, notes)
    values ('Bohemia — Ateliers créatifs', 'prestataire', '{"Ateliers créatifs"}', 'Ateliers faits par Bohemia. 1 animatrice pour 10 enfants.') returning id into sid;
  end if;
  for f in select * from public.formulas where category = 'Ateliers créatifs' order by sort_order loop
    select id into pid from public.supplier_products where supplier_id = sid and (formula_code = f.code or lower(name) = lower(f.name)) limit 1;
    if pid is null then
      unit := case when f.pricing->>'mode' = 'par_enfant' then 'enfant' else 'forfait' end;
      price := nullif(f.pricing->>'price', '')::numeric;
      insert into public.supplier_products (supplier_id, category, name, unit, sort_order, description, formula_code)
      values (sid, 'Ateliers créatifs', f.name, unit, f.sort_order, f.description, f.code) returning id into pid;
      insert into public.supplier_product_prices (product_id, cost_mad, price_mad, price_mode)
      values (pid, null, price, 'fixe') on conflict (product_id) do nothing;
    end if;
  end loop;
end $$;

-- ==================== 20261201000023_catalogue_panneaux.sql ====================
-- 23 · Catalogue des panneaux : 45 panneaux 3D gris (30 lettres A→P et A1→A14, 15 orientaux MDF)
--      + 14 panneaux MDF décorés (PAN-M01 → PAN-M14)
-- Photos fixes du site : public/catalogue/panneaux/ (chemin « /catalogue/… » dans photo_path).
-- Quantité 1 par panneau (à corriger au dépôt). Épaisseur 1 à 2 cm (3 max), habillage vinyle possible.
-- Sans risque si collé deux fois : un panneau déjà présent (même code) n'est pas recréé.

insert into public.stock_items (code, name, category_id, material, shape, dimensions, photo_path, themes, color, qty_good, unit, notes)
select v.code, v.name, (select id from public.stock_categories where name = 'Panneaux & estrades'),
       v.material, v.shape, v.dimensions, v.photo_path, v.themes::text[], 'Brut (à habiller)', 1, 'pièce',
       'Épaisseur 1 à 2 cm (3 cm max). Habillage vinyle possible.'
from (values
  ('PAN-A', 'Panneau A', 'Forex', 'arche', '95 × 190 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-a.jpg', '{}'),
  ('PAN-B', 'Panneau B', 'Forex', 'arche', '90 × 185 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-b.jpg', '{}'),
  ('PAN-C', 'Panneau C', 'Forex', 'arche', '105 × 200 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-c.jpg', '{}'),
  ('PAN-D', 'Panneau D', 'Forex', 'arche', '95 × 190 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-d.jpg', '{}'),
  ('PAN-E', 'Panneau E', 'Forex', 'rectangle', '115 × 200 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-e.jpg', '{}'),
  ('PAN-F', 'Panneau F', 'Forex', 'rectangle', '105 × 190 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-f.jpg', '{}'),
  ('PAN-G', 'Panneau G', 'MDF', 'rectangle', '135 × 210 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-g.jpg', '{}'),
  ('PAN-H', 'Panneau H', 'Forex', 'rectangle', '115 × 205 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-h.jpg', '{}'),
  ('PAN-I', 'Panneau I', 'Forex', 'rectangle', '115 × 200 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-i.jpg', '{}'),
  ('PAN-J', 'Panneau J', 'Forex', 'rectangle', '70 × 180 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-j.jpg', '{}'),
  ('PAN-K', 'Panneau K', 'Forex', 'rectangle', '108 × 205 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-k.jpg', '{}'),
  ('PAN-L', 'Panneau L', 'MDF', 'rectangle', '138 × 206 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-l.jpg', '{}'),
  ('PAN-M', 'Panneau M', 'MDF', 'rectangle', '140 × 207 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-m.jpg', '{}'),
  ('PAN-N', 'Panneau N', 'MDF', 'rectangle', '161 × 208 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-n.jpg', '{}'),
  ('PAN-O', 'Panneau O', 'Forex', 'arche', '75 × 145 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-o.jpg', '{}'),
  ('PAN-P', 'Panneau P', 'Forex', 'arche', '110 × 200 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-p.jpg', '{}'),
  ('PAN-A1', 'Panneau A1', 'Forex', 'quart darche', '70 × 180 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-a1.jpg', '{}'),
  ('PAN-A2', 'Panneau A2', 'Forex', 'festonné', '85 × 170 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-a2.jpg', '{}'),
  ('PAN-A3', 'Panneau A3', 'Forex', 'festonné', '120 × 190 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-a3.jpg', '{}'),
  ('PAN-A4', 'Panneau A4', 'Forex', 'biseauté', '90 × 187 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-a4.jpg', '{}'),
  ('PAN-A5', 'Panneau A5', 'Forex', 'biseauté', '90 × 178 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-a5.jpg', '{}'),
  ('PAN-A6', 'Panneau A6', 'Forex', 'biseauté', '65 × 140 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-a6.jpg', '{}'),
  ('PAN-A7', 'Panneau A7', 'Forex', 'pans coupés', '103 × 176 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-a7.jpg', '{}'),
  ('PAN-A8', 'Panneau A8', 'Forex', 'demi-cercle', 'hauteur 75 cm · largeur à mesurer', '/catalogue/panneaux/lettre-a8.jpg', '{}'),
  ('PAN-A9', 'Panneau A9', 'Forex', 'quart darche', '52 × 108 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-a9.jpg', '{}'),
  ('PAN-A10', 'Panneau A10', 'Forex', 'nuage', 'hauteur 151 cm · largeur à mesurer', '/catalogue/panneaux/lettre-a10.jpg', '{}'),
  ('PAN-A11', 'Panneau A11', 'Forex', 'arche', '70 × 90 cm (largeur × hauteur)', '/catalogue/panneaux/lettre-a11.jpg', '{}'),
  ('PAN-A12', 'Panneau A12', 'Forex', 'quart darche', 'hauteur 160 cm · largeur à mesurer', '/catalogue/panneaux/lettre-a12.jpg', '{}'),
  ('PAN-A13', 'Panneau A13', 'Forex', 'biseauté', 'hauteur 145 cm · largeur à mesurer', '/catalogue/panneaux/lettre-a13.jpg', '{}'),
  ('PAN-A14', 'Panneau A14', 'Forex', 'arche ouverte', 'hauteur 145 cm · largeur à mesurer', '/catalogue/panneaux/lettre-a14.jpg', '{}'),
  ('PAN-OR01', 'Panneau oriental 01 — Sommet arrondi 1', 'MDF', 'dôme', '100 × 179 cm (largeur × hauteur)', '/catalogue/panneaux/oriental-01.jpg', '{Ramadan}'),
  ('PAN-OR02', 'Panneau oriental 02 — Sommet à ressaut', 'MDF', 'dôme', '103 × 198 cm (largeur × hauteur)', '/catalogue/panneaux/oriental-02.jpg', '{Ramadan}'),
  ('PAN-OR03', 'Panneau oriental 03 — Angles supérieurs arrondis', 'MDF', 'arche', '100 × 195 cm (largeur × hauteur)', '/catalogue/panneaux/oriental-03.jpg', '{Ramadan}'),
  ('PAN-OR04', 'Panneau oriental 04 — Sommet arrondi 2', 'MDF', 'dôme', '90 × 165 cm (largeur × hauteur)', '/catalogue/panneaux/oriental-04.jpg', '{Ramadan}'),
  ('PAN-OR05', 'Panneau oriental 05 — Sommet arrondi 3', 'MDF', 'dôme', '85 × 155 cm (largeur × hauteur)', '/catalogue/panneaux/oriental-05.jpg', '{Ramadan}'),
  ('PAN-OR06', 'Panneau oriental 06 — Sommet pointu 1', 'MDF', 'oriental', '100 × 180 cm (largeur × hauteur)', '/catalogue/panneaux/oriental-06.jpg', '{Ramadan}'),
  ('PAN-OR07', 'Panneau oriental 07 — Sommet pointu 2', 'MDF', 'oriental', '110 × 183 cm (largeur × hauteur)', '/catalogue/panneaux/oriental-07.jpg', '{Ramadan}'),
  ('PAN-OR08', 'Panneau oriental 08 — Sommet pointu 3', 'MDF', 'oriental', '114 × 203 cm (largeur × hauteur)', '/catalogue/panneaux/oriental-08.jpg', '{Ramadan}'),
  ('PAN-OR09', 'Panneau oriental 09 — Sommet pointu 4', 'MDF', 'oriental', '85 × 170 cm (largeur × hauteur)', '/catalogue/panneaux/oriental-09.jpg', '{Ramadan}'),
  ('PAN-OR10', 'Panneau oriental 10 — Huit ouvertures', 'MDF', 'rectangle ajouré', 'hauteur 200 cm · largeur à mesurer', '/catalogue/panneaux/oriental-10.jpg', '{Ramadan}'),
  ('PAN-OR11', 'Panneau oriental 11 — Six cadres', 'MDF', 'rectangle', '230 × 200 cm (largeur × hauteur)', '/catalogue/panneaux/oriental-11.jpg', '{Ramadan}'),
  ('PAN-OR12', 'Panneau oriental 12 — Ajouré oriental 1', 'MDF', 'oriental ajouré', 'à mesurer', '/catalogue/panneaux/oriental-12.jpg', '{Ramadan}'),
  ('PAN-OR13', 'Panneau oriental 13 — Ajouré oriental 2', 'MDF', 'oriental ajouré', 'à mesurer', '/catalogue/panneaux/oriental-13.jpg', '{Ramadan}'),
  ('PAN-OR14', 'Panneau oriental 14 — Grand rectangle lisse', 'MDF', 'rectangle', '200 × 250 cm (largeur × hauteur)', '/catalogue/panneaux/oriental-14.jpg', '{Ramadan}'),
  ('PAN-OR15', 'Panneau oriental 15 — Grand rectangle ajouré', 'MDF', 'rectangle ajouré', '200 × 250 cm (largeur × hauteur)', '/catalogue/panneaux/oriental-15.jpg', '{Ramadan}')
) as v(code, name, material, shape, dimensions, photo_path, themes)
where not exists (select 1 from public.stock_items s where upper(s.code) = upper(v.code));

-- 14 panneaux MDF 3D décorés (ajoutés le 1er déc). Dimensions à mesurer au dépôt.
insert into public.stock_items (code, name, category_id, material, shape, color, dimensions, photo_path, qty_good, unit, notes)
select v.code, v.name, (select id from public.stock_categories where name = 'Panneaux & estrades'),
       'MDF', v.shape, v.color, 'à mesurer', v.photo_path, 1, 'pièce',
       'Panneau MDF 3D. Habillage vinyle possible.'
from (values
  ('PAN-M01', 'Panneau MDF 01 — Vague lilas pailletée', 'vague', 'Lilas, fond paillettes violet', '/catalogue/panneaux/mdf-01.jpg'),
  ('PAN-M02', 'Panneau MDF 02 — Nuage jaune vichy', 'nuage', 'Jaune, fond vichy jaune', '/catalogue/panneaux/mdf-02.jpg'),
  ('PAN-M03', 'Panneau MDF 03 — Portique bleu', 'cadre ouvert', 'Bleu roi', '/catalogue/panneaux/mdf-03.jpg'),
  ('PAN-M04', 'Panneau MDF 04 — Niche arche à étagères', 'arche', 'Beige', '/catalogue/panneaux/mdf-04.jpg'),
  ('PAN-M05', 'Panneau MDF 05 — Niches orientales turquoise', 'rectangle à niches', 'Blanc, niches turquoise', '/catalogue/panneaux/mdf-05.jpg'),
  ('PAN-M06', 'Panneau MDF 06 — Mur à étagères bois', 'rectangle', 'Beige, étagères bois', '/catalogue/panneaux/mdf-06.jpg'),
  ('PAN-M07', 'Panneau MDF 07 — Panneau à moulure', 'rectangle', 'Crème', '/catalogue/panneaux/mdf-07.jpg'),
  ('PAN-M08', 'Panneau MDF 08 — Panneau fenêtre à volets', 'rectangle', 'Beige', '/catalogue/panneaux/mdf-08.jpg'),
  ('PAN-M09', 'Panneau MDF 09 — Arche à gradins', 'arche ouverte', 'Beige', '/catalogue/panneaux/mdf-09.jpg'),
  ('PAN-M10', 'Panneau MDF 10 — Arche rose toile de Jouy', 'arche', 'Rose, fond toile de Jouy', '/catalogue/panneaux/mdf-10.jpg'),
  ('PAN-M11', 'Panneau MDF 11 — Moucharabieh à étagères', 'rectangle ajouré', 'Crème', '/catalogue/panneaux/mdf-11.jpg'),
  ('PAN-M12', 'Panneau MDF 12 — Treillis vert', 'rectangle ajouré', 'Vert d''eau', '/catalogue/panneaux/mdf-12.jpg'),
  ('PAN-M13', 'Panneau MDF 13 — Arche treillis verte', 'arche ouverte', 'Vert d''eau', '/catalogue/panneaux/mdf-13.jpg'),
  ('PAN-M14', 'Panneau MDF 14 — Niche festonnée rose et verte', 'arche à étagères', 'Rose et vert, papier peint fleuri', '/catalogue/panneaux/mdf-14.jpg')
) as v(code, name, shape, color, photo_path)
where not exists (select 1 from public.stock_items s where upper(s.code) = upper(v.code));

-- ==================== 20261201000024_catalogue_materiel.sql ====================
-- 24 · Catalogue du matériel : tables, salons, estrades, déco, stands, chiffres & lettres, néons, panneaux
-- 105 articles (photos 3D dans public/catalogue/materiel/), carrousel de photos (photo_paths),
-- 4 nouvelles catégories. Quantité 1 par article (à corriger au dépôt). Sans doublon si collé deux fois.

alter table public.stock_items add column if not exists photo_paths text[] not null default '{}';

insert into public.stock_categories (name, icon, color, sort_order)
select v.name, v.icon, v.color, v.sort_order from (values
  ('Salons & chaises', 'table', 'sand', 25),
  ('Stands', 'frame', 'rose', 27),
  ('Chiffres & lettres géantes', 'sparkles', 'plum', 85),
  ('Néons', 'light', 'ochre', 95)
) as v(name, icon, color, sort_order)
where not exists (select 1 from public.stock_categories c where c.name = v.name);

insert into public.stock_items (code, name, category_id, color, material, dimensions, photo_path, photo_paths, qty_good, unit)
select v.code, v.name, (select id from public.stock_categories c where c.name = v.cat),
       v.color, v.material, v.dimensions, v.photo_path, v.photo_paths::text[], 1, 'pièce'
from (values
  ('PAN-M15', 'Arche à étagères orange et rose', 'Panneaux & estrades', 'Orange, intérieur rose', 'MDF', 'à mesurer', '/catalogue/materiel/pan-m15-1.jpg', '{}'),
  ('PAN-M16', 'Panneau hublot toile de Jouy', 'Panneaux & estrades', 'Crème, centre toile de Jouy bleue', 'MDF', 'à mesurer', '/catalogue/materiel/pan-m16-1.jpg', '{}'),
  ('PAN-M17', 'Panneau festonné à étagères', 'Panneaux & estrades', 'Taupe, étagères bois', 'MDF', 'à mesurer', '/catalogue/materiel/pan-m17-1.jpg', '{}'),
  ('PAN-M18', 'Panneau vagues crème à pois', 'Panneaux & estrades', 'Crème, pois colorés', 'MDF', 'à mesurer', '/catalogue/materiel/pan-m18-1.jpg', '{}'),
  ('PAN-M19', 'Grille blanche sur pieds', 'Panneaux & estrades', 'Blanc', 'Métal', 'à mesurer', '/catalogue/materiel/pan-m19-1.jpg', '{}'),
  ('PAN-M20', 'Cadre étagères bois doré', 'Panneaux & estrades', 'Bois doré', 'Bois', 'à mesurer', '/catalogue/materiel/pan-m20-1.jpg', '{}'),
  ('PAN-M21', 'Panneau arche crème', 'Panneaux & estrades', 'Crème', 'MDF', 'à mesurer', '/catalogue/materiel/pan-m21-1.jpg', '{}'),
  ('PAN-M22', 'Panneau rectangle vert (plan de table)', 'Panneaux & estrades', 'Vert sauge', 'MDF', 'à mesurer', '/catalogue/materiel/pan-m22-1.jpg', '{}'),
  ('PAN-M23', 'Panneau effet travertin biseauté', 'Panneaux & estrades', 'Travertin beige', 'MDF', 'à mesurer', '/catalogue/materiel/pan-m23-1.jpg', '{}'),
  ('PAN-M24', 'Arche rose étroite', 'Panneaux & estrades', 'Rose', 'MDF', 'à mesurer', '/catalogue/materiel/pan-m24-1.jpg', '{}'),
  ('PAN-M25', 'Panneau blanc avec applique', 'Panneaux & estrades', 'Blanc', 'MDF', 'à mesurer', '/catalogue/materiel/pan-m25-1.jpg', '{}'),
  ('EST-01', 'Estrade bois en 2 parties', 'Panneaux & estrades', 'Bois naturel', 'Bois', '2 m + 1,50 m × 1 m, hauteur 10 cm', '/catalogue/materiel/est-01-1.jpg', '{}'),
  ('EST-02', 'Estrade beige', 'Panneaux & estrades', 'Beige', 'Bois', 'à mesurer', '/catalogue/materiel/est-02-1.jpg', '{}'),
  ('EST-03', 'Estrade ronde rouge', 'Panneaux & estrades', 'Rouge', 'Bois', 'à mesurer', '/catalogue/materiel/est-03-1.jpg', '{}'),
  ('EST-04', 'Estrade demi-lune bois', 'Panneaux & estrades', 'Bois naturel, pieds noirs', 'Bois et métal', 'à mesurer', '/catalogue/materiel/est-04-1.jpg', '{}'),
  ('TAB-01', 'Table niche arche (grand)', 'Tables & mobilier', 'Blanc cassé', 'MDF', 'à mesurer', '/catalogue/materiel/tab-01-1.jpg', '{}'),
  ('TAB-02', 'Table niche arche (petit)', 'Tables & mobilier', 'Blanc cassé', 'MDF', 'à mesurer', '/catalogue/materiel/tab-02-1.jpg', '{}'),
  ('TAB-03', 'Colonne cannelée crème', 'Tables & mobilier', 'Crème', 'MDF', 'à mesurer', '/catalogue/materiel/tab-03-1.jpg', '{}'),
  ('TAB-04', 'Comptoir vichy rose', 'Tables & mobilier', 'Crème, panneaux vichy rose', 'MDF', 'à mesurer', '/catalogue/materiel/tab-04-1.jpg', '{}'),
  ('TAB-05', 'Comptoir toile de Jouy (bar à mocktails)', 'Tables & mobilier', 'Blanc, toile de Jouy bleue', 'MDF', 'à mesurer', '/catalogue/materiel/tab-05-1.jpg', '{}'),
  ('TAB-06', 'Table basse palette blanche', 'Tables & mobilier', 'Blanc', 'Bois', 'à mesurer', '/catalogue/materiel/tab-06-1.jpg', '{}'),
  ('TAB-07', 'Set de 8 socles crème (hauteurs graduées)', 'Tables & mobilier', 'Crème', 'MDF', 'à mesurer', '/catalogue/materiel/tab-07-1.jpg', '{}'),
  ('TAB-08', 'Table basse travertin', 'Tables & mobilier', 'Travertin beige', null, 'à mesurer', '/catalogue/materiel/tab-08-1.jpg', '{}'),
  ('TAB-09', 'Guéridon diabolo', 'Tables & mobilier', 'Crème ou taupe', 'MDF', 'à mesurer', '/catalogue/materiel/tab-09-1.jpg', '{/catalogue/materiel/tab-09-2.jpg}'),
  ('TAB-10', 'Tabouret plissé rose', 'Tables & mobilier', 'Rose', null, 'à mesurer', '/catalogue/materiel/tab-10-1.jpg', '{}'),
  ('TAB-11', 'Tabouret velours bordeaux (bas)', 'Tables & mobilier', 'Bordeaux, pieds bois foncé', 'Bois et velours', 'à mesurer', '/catalogue/materiel/tab-11-1.jpg', '{/catalogue/materiel/tab-11-2.jpg}'),
  ('TAB-12', 'Tabouret velours bordeaux (haut)', 'Tables & mobilier', 'Bordeaux, pieds bois foncé', 'Bois et velours', 'à mesurer', '/catalogue/materiel/tab-12-1.jpg', '{}'),
  ('TAB-13', 'Console vague beige', 'Tables & mobilier', 'Beige', 'MDF', 'à mesurer', '/catalogue/materiel/tab-13-1.jpg', '{}'),
  ('TAB-14', 'Cylindre blanc', 'Tables & mobilier', 'Blanc', 'MDF', 'à mesurer', '/catalogue/materiel/tab-14-1.jpg', '{}'),
  ('TAB-15', 'Cylindre étoiles (cirque)', 'Tables & mobilier', 'Crème, bande rouge, étoiles', 'Cylindre habillé', 'à mesurer', '/catalogue/materiel/tab-15-1.jpg', '{}'),
  ('TAB-16', 'Cylindre arlequin (cirque)', 'Tables & mobilier', 'Rose et bleu ciel', 'Cylindre habillé', 'à mesurer', '/catalogue/materiel/tab-16-1.jpg', '{}'),
  ('TAB-17', 'Bloc rouge', 'Tables & mobilier', 'Rouge', 'MDF', 'à mesurer', '/catalogue/materiel/tab-17-1.jpg', '{}'),
  ('TAB-18', 'Colonne orange', 'Tables & mobilier', 'Orange', 'MDF', 'à mesurer', '/catalogue/materiel/tab-18-1.jpg', '{}'),
  ('TAB-19', 'Table ovale festonnée bleue', 'Tables & mobilier', 'Bleu ciel, plateau blanc', 'MDF', 'à mesurer', '/catalogue/materiel/tab-19-1.jpg', '{}'),
  ('TAB-20', 'Cube blanc', 'Tables & mobilier', 'Blanc', 'MDF', 'à mesurer', '/catalogue/materiel/tab-20-1.jpg', '{}'),
  ('TAB-21', 'Table basse ronde cannelée', 'Tables & mobilier', 'Bleu ciel', 'MDF', 'à mesurer', '/catalogue/materiel/tab-21-1.jpg', '{}'),
  ('TAB-22', 'Support à gâteau bleu marine', 'Tables & mobilier', 'Bleu marine', 'Bois', 'à mesurer', '/catalogue/materiel/tab-22-1.jpg', '{/catalogue/materiel/tab-22-2.jpg}'),
  ('TAB-23', 'Cube habillé fleuri', 'Tables & mobilier', 'Imprimé fleurs', 'MDF', 'à mesurer', '/catalogue/materiel/tab-23-1.jpg', '{}'),
  ('TAB-24', 'Support à gâteau rouge', 'Tables & mobilier', 'Rouge', 'Bois', 'à mesurer', '/catalogue/materiel/tab-24-1.jpg', '{/catalogue/materiel/tab-24-2.jpg}'),
  ('TAB-25', 'Mange-debout bleu', 'Tables & mobilier', 'Plateau bleu, pieds blancs', 'Métal', 'à mesurer', '/catalogue/materiel/tab-25-1.jpg', '{}'),
  ('TAB-26', 'Présentoir 3 plateaux blanc', 'Tables & mobilier', 'Blanc', 'MDF', 'à mesurer', '/catalogue/materiel/tab-26-1.jpg', '{}'),
  ('TAB-27', 'Colonnes roses (grand modèle)', 'Tables & mobilier', 'Rose poudré', 'MDF', 'à mesurer', '/catalogue/materiel/tab-27-1.jpg', '{}'),
  ('TAB-28', 'Colonnes roses (petit modèle)', 'Tables & mobilier', 'Rose poudré', 'MDF', 'à mesurer', '/catalogue/materiel/tab-28-1.jpg', '{}'),
  ('TAB-29', 'Support à gâteau turquoise', 'Tables & mobilier', 'Turquoise', null, 'à mesurer', '/catalogue/materiel/tab-29-1.jpg', '{}'),
  ('TAB-30', 'Plateau bordeaux sur pieds', 'Tables & mobilier', 'Bordeaux', 'Bois', 'à mesurer', '/catalogue/materiel/tab-30-1.jpg', '{}'),
  ('TAB-31', 'Table festonnée', 'Tables & mobilier', 'Bleu ou rose, plateau crème', 'MDF', 'à mesurer', '/catalogue/materiel/tab-31-1.jpg', '{/catalogue/materiel/tab-31-2.jpg}'),
  ('TAB-32', 'Table festonnée rayée rose', 'Tables & mobilier', 'Rayures rose et blanc', 'MDF', 'à mesurer', '/catalogue/materiel/tab-32-1.jpg', '{}'),
  ('SAL-01', 'Chaise de bar velours bleu', 'Salons & chaises', 'Bleu, pieds blancs', 'Métal et velours', 'à mesurer', '/catalogue/materiel/sal-01-1.jpg', '{}'),
  ('SAL-02', 'Canapé bouclette crème', 'Salons & chaises', 'Crème', 'Tissu bouclette', 'à mesurer', '/catalogue/materiel/sal-02-1.jpg', '{}'),
  ('SAL-03', 'Fauteuil bouclette crème', 'Salons & chaises', 'Crème', 'Tissu bouclette', 'à mesurer', '/catalogue/materiel/sal-03-1.jpg', '{}'),
  ('SAL-04', 'Pouf bouclette crème', 'Salons & chaises', 'Crème', 'Tissu bouclette', 'à mesurer', '/catalogue/materiel/sal-04-1.jpg', '{}'),
  ('SAL-05', 'Parasol déporté terracotta', 'Salons & chaises', 'Terracotta', 'Toile et métal', 'à mesurer', '/catalogue/materiel/sal-05-1.jpg', '{}'),
  ('SAL-06', 'Parasol à franges crème', 'Salons & chaises', 'Crème, mât bois', 'Toile et bois', 'à mesurer', '/catalogue/materiel/sal-06-1.jpg', '{}'),
  ('SAL-07', 'Pouf berbère rayé', 'Salons & chaises', 'Rouge et crème', 'Tissu', 'à mesurer', '/catalogue/materiel/sal-07-1.jpg', '{}'),
  ('SAL-08', 'Chaise Tiffany enfant blanche', 'Salons & chaises', 'Blanc', null, 'à mesurer', '/catalogue/materiel/sal-08-1.jpg', '{}'),
  ('SAL-09', 'Chaise enfant rose', 'Salons & chaises', 'Rose, pieds bois', null, 'à mesurer', '/catalogue/materiel/sal-09-1.jpg', '{}'),
  ('SAL-10', 'Fauteuil rotin enfant', 'Salons & chaises', 'Rotin naturel', 'Rotin', 'à mesurer', '/catalogue/materiel/sal-10-1.jpg', '{}'),
  ('DEC-01', 'Barrière bois', 'Décoration', 'Bois naturel', 'Bois', 'à mesurer', '/catalogue/materiel/dec-01-1.jpg', '{}'),
  ('DEC-02', 'Cubes BABY', 'Décoration', 'Crème, lettres bleu et rose', 'MDF', 'à mesurer', '/catalogue/materiel/dec-02-1.jpg', '{}'),
  ('DEC-03', 'Étagère alvéoles bois', 'Décoration', 'Bois', 'Bois', 'à mesurer', '/catalogue/materiel/dec-03-1.jpg', '{}'),
  ('DEC-04', 'Présentoir Welcome avec bac', 'Décoration', 'Crème', 'MDF', 'à mesurer', '/catalogue/materiel/dec-04-1.jpg', '{}'),
  ('DEC-05', 'Montgolfière rose', 'Décoration', 'Rose et crème', null, 'à mesurer', '/catalogue/materiel/dec-05-1.jpg', '{}'),
  ('DEC-06', 'Caisse en bois', 'Décoration', 'Bois foncé', 'Bois', 'à mesurer', '/catalogue/materiel/dec-06-1.jpg', '{}'),
  ('DEC-07', 'Petit chevalet', 'Décoration', 'Blanc ou rose', 'Bois', 'à mesurer', '/catalogue/materiel/dec-07-1.jpg', '{/catalogue/materiel/dec-07-2.jpg}'),
  ('DEC-08', 'Étagère échelle blanche', 'Décoration', 'Blanc', 'Bois', 'à mesurer', '/catalogue/materiel/dec-08-1.jpg', '{}'),
  ('DEC-09', 'Grand chevalet bois', 'Décoration', 'Bois naturel', 'Bois', 'à mesurer', '/catalogue/materiel/dec-09-1.jpg', '{}'),
  ('DEC-10', 'Socle tambour de cirque', 'Décoration', 'Blanc et rose', 'MDF', 'à mesurer', '/catalogue/materiel/dec-10-1.jpg', '{}'),
  ('DEC-11', 'Grande roue décorative', 'Décoration', 'Blanc', 'MDF', 'à mesurer', '/catalogue/materiel/dec-11-1.jpg', '{}'),
  ('DEC-12', 'Plateau rond mosaïque', 'Décoration', 'Rose, orange, jaune', 'Bois', 'à mesurer', '/catalogue/materiel/dec-12-1.jpg', '{}'),
  ('DEC-13', 'Échelle bambou', 'Décoration', 'Bambou naturel', 'Bambou', 'à mesurer', '/catalogue/materiel/dec-13-1.jpg', '{}'),
  ('DEC-14', 'Découpe fleur blanche', 'Décoration', 'Blanc', 'Forex', 'à mesurer', '/catalogue/materiel/dec-14-1.jpg', '{}'),
  ('DEC-15', 'Découpe oiseau blanche', 'Décoration', 'Blanc', 'Forex', 'à mesurer', '/catalogue/materiel/dec-15-1.jpg', '{}'),
  ('STA-01', 'Stand festonné rose', 'Stands', 'Rose', 'Bois', 'à mesurer', '/catalogue/materiel/sta-01-1.jpg', '{}'),
  ('STA-02', 'Stand crème à parasol à franges', 'Stands', 'Crème', 'Bois', 'à mesurer', '/catalogue/materiel/sta-02-1.jpg', '{}'),
  ('STA-03', 'Stand à auvent rayé', 'Stands', 'Blanc, auvent rose, vert ou bleu', 'Bois', 'à mesurer', '/catalogue/materiel/sta-03-1.jpg', '{/catalogue/materiel/sta-03-2.jpg,/catalogue/materiel/sta-03-3.jpg}'),
  ('LET-01', 'Mot ONE lumineux', 'Chiffres & lettres géantes', 'Crème, ampoules blanc chaud', 'Bois', 'Hauteur 55 cm', '/catalogue/materiel/let-01-1.jpg', '{/catalogue/materiel/let-01-2.jpg}'),
  ('LET-02', 'Chiffre lumineux 9', 'Chiffres & lettres géantes', 'Rose ou blanc, ampoules blanc chaud', 'Bois', 'Hauteur 1,10 m', '/catalogue/materiel/let-02-1.jpg', '{/catalogue/materiel/let-02-2.jpg}'),
  ('LET-03', 'Lettre A blanche', 'Chiffres & lettres géantes', 'Blanc', 'MDF', 'Hauteur 1 m (sans lumière)', '/catalogue/materiel/let-03-1.jpg', '{}'),
  ('LET-04', 'Lettre M blanche', 'Chiffres & lettres géantes', 'Blanc', 'MDF', 'Hauteur 1 m (sans lumière)', '/catalogue/materiel/let-04-1.jpg', '{}'),
  ('LET-05', 'Lettre S blanche', 'Chiffres & lettres géantes', 'Blanc', 'MDF', 'Hauteur 1 m (sans lumière)', '/catalogue/materiel/let-05-1.jpg', '{}'),
  ('LET-06', 'Lettre M rose « Maria »', 'Chiffres & lettres géantes', 'Rose', 'MDF', 'à mesurer', '/catalogue/materiel/let-06-1.jpg', '{}'),
  ('LET-07', 'Chiffre lumineux 0', 'Chiffres & lettres géantes', 'Blanc, ampoules blanc chaud', 'Bois', 'Hauteur 1,10 m', '/catalogue/materiel/let-07-1.jpg', '{}'),
  ('LET-08', 'Chiffre lumineux 1', 'Chiffres & lettres géantes', 'Blanc, ampoules blanc chaud', 'Bois', 'Hauteur 1,10 m', '/catalogue/materiel/let-08-1.jpg', '{}'),
  ('LET-09', 'Chiffre lumineux 2', 'Chiffres & lettres géantes', 'Blanc, ampoules blanc chaud', 'Bois', 'Hauteur 1,10 m', '/catalogue/materiel/let-09-1.jpg', '{}'),
  ('LET-10', 'Chiffre lumineux 3', 'Chiffres & lettres géantes', 'Blanc, ampoules blanc chaud', 'Bois', 'Hauteur 1,10 m', '/catalogue/materiel/let-10-1.jpg', '{}'),
  ('LET-11', 'Chiffre lumineux 4', 'Chiffres & lettres géantes', 'Blanc, ampoules blanc chaud', 'Bois', 'Hauteur 1,10 m', '/catalogue/materiel/let-11-1.jpg', '{}'),
  ('LET-12', 'Chiffre lumineux 5', 'Chiffres & lettres géantes', 'Blanc, ampoules blanc chaud', 'Bois', 'Hauteur 1,10 m', '/catalogue/materiel/let-12-1.jpg', '{}'),
  ('LET-13', 'Chiffre lumineux 6', 'Chiffres & lettres géantes', 'Blanc, ampoules blanc chaud', 'Bois', 'Hauteur 1,10 m', '/catalogue/materiel/let-13-1.jpg', '{}'),
  ('LET-14', 'Chiffre lumineux 7', 'Chiffres & lettres géantes', 'Blanc, ampoules blanc chaud', 'Bois', 'Hauteur 1,10 m', '/catalogue/materiel/let-14-1.jpg', '{}'),
  ('LET-15', 'Chiffre lumineux 8', 'Chiffres & lettres géantes', 'Blanc, ampoules blanc chaud', 'Bois', 'Hauteur 1,10 m', '/catalogue/materiel/let-15-1.jpg', '{}'),
  ('LET-16', 'Mot GRAD lumineux', 'Chiffres & lettres géantes', 'Blanc, ampoules blanc chaud', 'Bois', 'Hauteur 1,10 m', '/catalogue/materiel/let-16-1.jpg', '{}'),
  ('LET-17', 'Mot OH BABY', 'Chiffres & lettres géantes', 'Blanc', 'Bois', 'Hauteur 1,10 m (sans lumière)', '/catalogue/materiel/let-17-1.jpg', '{}'),
  ('LET-18', 'Mot حب (Hob) lumineux', 'Chiffres & lettres géantes', 'Blanc, ampoules blanc chaud', 'Bois', 'Largeur 2 m', '/catalogue/materiel/let-18-1.jpg', '{}'),
  ('NEO-01', 'Néon Bride to be', 'Néons', 'Blanc chaud', 'Néon LED', 'à mesurer', '/catalogue/materiel/neo-01-1.jpg', '{}'),
  ('NEO-02', 'Néon 35', 'Néons', 'Blanc chaud', 'Néon LED', 'à mesurer', '/catalogue/materiel/neo-02-1.jpg', '{}'),
  ('NEO-03', 'Néon 4', 'Néons', 'Blanc chaud', 'Néon LED', 'à mesurer', '/catalogue/materiel/neo-03-1.jpg', '{}'),
  ('NEO-04', 'Néon logo Real Madrid', 'Néons', 'Blanc chaud', 'Néon LED', 'à mesurer', '/catalogue/materiel/neo-04-1.jpg', '{}'),
  ('NEO-05', 'Néon Better Together', 'Néons', 'Blanc chaud', 'Néon LED', 'à mesurer', '/catalogue/materiel/neo-05-1.jpg', '{}'),
  ('NEO-06', 'Néon Summer Party', 'Néons', 'Jaune, rose et bleu', 'Néon LED', 'à mesurer', '/catalogue/materiel/neo-06-1.jpg', '{}'),
  ('NEO-07', 'Néon Oh Baby', 'Néons', 'Blanc chaud', 'Néon LED', 'à mesurer', '/catalogue/materiel/neo-07-1.jpg', '{}'),
  ('NEO-08', 'Néon Happy Birthday', 'Néons', 'Blanc chaud', 'Néon LED', 'à mesurer', '/catalogue/materiel/neo-08-1.jpg', '{}'),
  ('NEO-09', 'Néon Let''s Party', 'Néons', 'Blanc chaud', 'Néon LED', 'à mesurer', '/catalogue/materiel/neo-09-1.jpg', '{}'),
  ('NEO-10', 'Néon Will you marry me?', 'Néons', 'Blanc chaud', 'Néon LED', 'à mesurer', '/catalogue/materiel/neo-10-1.jpg', '{}'),
  ('NEO-11', 'Néon Marhaban bikum (مرحبا بكم)', 'Néons', 'Blanc chaud', 'Néon LED', 'à mesurer', '/catalogue/materiel/neo-11-1.jpg', '{}'),
  ('NEO-12', 'Néon Congrats', 'Néons', 'Blanc chaud', 'Néon LED', 'à mesurer', '/catalogue/materiel/neo-12-1.jpg', '{}')
) as v(code, name, cat, color, material, dimensions, photo_path, photo_paths)
where not exists (select 1 from public.stock_items s where upper(s.code) = upper(v.code));

-- ==================== 20261201000025_chiffres_proprietaire.sql ====================
-- =====================================================================
-- BOHEMIA OS : les chiffres pour la propriétaire seule
-- - « Voir les montants » (finance.view) = la propriétaire SEULE, même pas un autre compte admin.
--   Factures, achats, paiements, prix d'achat, marges, TVA, contrats : elle seule.
-- - Nouvelle permission « Faire les devis » (quotes.make) : Douae (et Ayman s'il existe)
--   font les devis et voient leurs montants, rien d'autre en chiffres.
-- - La propriétaire = le premier compte Direction (admin) créé. Rejouable sans risque.
-- =====================================================================

create table if not exists public.finance_owner (
  employee_id uuid primary key references public.employees (id) on delete cascade
);
alter table public.finance_owner enable row level security;
drop policy if exists finance_owner_read on public.finance_owner;
create policy finance_owner_read on public.finance_owner for select to authenticated using (true);

insert into public.finance_owner (employee_id)
select id from public.employees
where role = 'admin' and status = 'actif' and not exists (select 1 from public.finance_owner)
order by created_at limit 1;

-- finance.view : seulement la propriétaire. Le reste ne change pas.
create or replace function public.has_perm(p text)
returns boolean language sql stable security definer set search_path = public as $$
  with me as (
    select id, role from public.employees where user_id = auth.uid() and status = 'actif'
  )
  select coalesce((
    select case
      when p = 'finance.view' then exists (select 1 from public.finance_owner o where o.employee_id = me.id)
      when me.role = 'admin' then true
      else coalesce(
        (select ep.granted from public.employee_permissions ep where ep.employee_id = me.id and ep.permission = p),
        exists (select 1 from public.role_permissions rp where rp.role = me.role and rp.permission = p)
      )
    end
    from me
  ), false)
$$;

create or replace function public.emp_has_perm(p_emp uuid, p text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select case
      when p = 'finance.view' then exists (select 1 from public.finance_owner o where o.employee_id = e.id)
      when e.role = 'admin' then true
      else coalesce(
        (select ep.granted from public.employee_permissions ep where ep.employee_id = e.id and ep.permission = p),
        exists (select 1 from public.role_permissions rp where rp.role = e.role and rp.permission = p))
    end
    from public.employees e where e.id = p_emp and e.status = 'actif'
  ), false)
$$;
revoke execute on function public.emp_has_perm(uuid, text) from public, anon;

-- Nouvelle permission : faire les devis
insert into public.permissions (key, label, module, sort_order)
values ('quotes.make', 'Faire les devis (voit les montants des devis seulement)', 'Finances', 56)
on conflict (key) do nothing;
update public.permissions set label = 'Tous les chiffres (propriétaire seule)' where key = 'finance.view';

insert into public.employee_permissions (employee_id, permission, granted)
select id, 'quotes.make', true from public.employees
where status = 'actif' and (first_name ilike 'doua%' or first_name ilike 'ayman%')
on conflict (employee_id, permission) do update set granted = true;

-- Devis : propriétaire + « Faire les devis »
drop policy if exists quotes_all on public.quotes;
create policy quotes_all on public.quotes for all to authenticated
  using (public.has_perm('finance.view') or public.has_perm('quotes.make'))
  with check (public.has_perm('finance.view') or public.has_perm('quotes.make'));
drop policy if exists qlines_all on public.quote_lines;
create policy qlines_all on public.quote_lines for all to authenticated
  using (public.has_perm('finance.view') or public.has_perm('quotes.make'))
  with check (public.has_perm('finance.view') or public.has_perm('quotes.make'));

-- Clients : visibles pour faire les devis
drop policy if exists clients_read on public.clients;
create policy clients_read on public.clients for select to authenticated
  using (public.has_perm('clients.manage') or public.has_perm('events.manage') or public.has_perm('finance.view') or public.has_perm('quotes.make'));

-- Formules : lecture pour faire un devis « depuis une formule » ; modification : propriétaire
drop policy if exists formulas_all on public.formulas;
drop policy if exists formulas_read on public.formulas;
drop policy if exists formulas_write on public.formulas;
create policy formulas_read on public.formulas for select to authenticated
  using (public.has_perm('finance.view') or public.has_perm('quotes.make'));
create policy formulas_write on public.formulas for all to authenticated
  using (public.has_perm('finance.view')) with check (public.has_perm('finance.view'));

-- Fichiers de devis signés (documents clients)
drop policy if exists "documents clients lecture" on storage.objects;
create policy "documents clients lecture" on storage.objects for select to authenticated
  using (bucket_id = 'client-docs' and (public.has_perm('finance.view') or public.has_perm('quotes.make')));
drop policy if exists "documents clients depot" on storage.objects;
create policy "documents clients depot" on storage.objects for insert to authenticated
  with check (bucket_id = 'client-docs' and (public.has_perm('finance.view') or public.has_perm('quotes.make')));

-- ==================== 20261201000026_import_gestion.sql ====================
-- =====================================================================
-- BOHEMIA OS : reprise de l'outil « Gestion & facturation »
-- - legacy_id : l'identifiant d'origine, pour pouvoir relancer l'import sans doublon
-- - expenses.notes : la remarque d'origine de chaque facture d'achat
-- - bank_lines : le relevé bancaire et la caisse (espèces), propriétaire seule
-- Les données elles-mêmes sont dans un fichier à part (jamais dans le code).
-- =====================================================================

alter table public.suppliers add column if not exists legacy_id text;
alter table public.clients add column if not exists legacy_id text;
alter table public.expenses add column if not exists legacy_id text;
alter table public.expenses add column if not exists notes text;
alter table public.invoices add column if not exists legacy_id text;
create unique index if not exists suppliers_legacy_uq on public.suppliers (legacy_id) where legacy_id is not null;
create unique index if not exists clients_legacy_uq on public.clients (legacy_id) where legacy_id is not null;
create unique index if not exists expenses_legacy_uq on public.expenses (legacy_id) where legacy_id is not null;
create unique index if not exists invoices_legacy_uq on public.invoices (legacy_id) where legacy_id is not null;

create table if not exists public.bank_lines (
  id uuid primary key default gen_random_uuid(),
  legacy_id text unique,
  account text not null default 'banque' check (account in ('banque', 'especes')),
  op_date date not null,
  label text not null default '',
  debit numeric(12, 2) not null default 0,
  credit numeric(12, 2) not null default 0,
  category text,
  note text,
  no_invoice boolean not null default false,
  supplier_id uuid references public.suppliers (id) on delete set null,
  client_id uuid references public.clients (id) on delete set null,
  expense_id uuid references public.expenses (id) on delete set null,
  invoice_id uuid references public.invoices (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists bank_lines_date_idx on public.bank_lines (account, op_date);
alter table public.bank_lines enable row level security;
drop policy if exists bank_lines_owner on public.bank_lines;
create policy bank_lines_owner on public.bank_lines for all to authenticated
  using (public.has_perm('finance.view')) with check (public.has_perm('finance.view'));

-- ==================== 20261201000027_stands_velours.sql ====================
-- 27 · Stock : 5 stands (crêpes, gaufres, poke bowl, pop-corn, crêpes & fontaine chocolat) + banc et tabouret velours rouge.
-- Mesures inconnues : « à mesurer » (page « Mesures à prendre »). Sans doublon si collé deux fois.
alter table public.stock_items add column if not exists photo_paths text[] not null default '{}';
insert into public.stock_categories (name, icon, color, sort_order)
select v.name, v.icon, v.color, v.sort_order from (values ('Salons & chaises', 'table', 'sand', 25), ('Stands', 'frame', 'rose', 27)) as v(name, icon, color, sort_order)
where not exists (select 1 from public.stock_categories c where c.name = v.name);

insert into public.stock_items (code, name, category_id, color, material, dimensions, photo_path, photo_paths, qty_good, unit)
select v.code, v.name, (select id from public.stock_categories c where c.name = v.cat),
       v.color, v.material, 'à mesurer', v.photo_path, '{}'::text[], 1, 'pièce'
from (values
  ('STA-04', 'Stand Crêpes Bar', 'Stands', 'Blanc, auvent festonné', 'Bois', '/catalogue/materiel/sta-04-1.jpg'),
  ('STA-05', 'Stand Gaufres Bar', 'Stands', 'Blanc, auvent festonné', 'Bois', '/catalogue/materiel/sta-05-1.jpg'),
  ('STA-06', 'Stand Poke Bowl Bar', 'Stands', 'Blanc, auvent rayé beige', 'Bois', '/catalogue/materiel/sta-06-1.jpg'),
  ('STA-07', 'Stand Pop-Corn (bois cannelé)', 'Stands', 'Blanc et bois cannelé', 'Bois', '/catalogue/materiel/sta-07-1.jpg'),
  ('STA-08', 'Stand Crêpes & fontaine chocolat (bois cannelé)', 'Stands', 'Blanc et bois cannelé', 'Bois', '/catalogue/materiel/sta-08-1.jpg'),
  ('SAL-11', 'Banc velours rouge à franges', 'Salons & chaises', 'Rouge', 'Velours, pieds bois', '/catalogue/materiel/sal-11-1.jpg'),
  ('SAL-12', 'Tabouret velours rouge à franges', 'Salons & chaises', 'Rouge bordeaux', 'Velours, pied bois', '/catalogue/materiel/sal-12-1.jpg')
) as v(code, name, cat, color, material, photo_path)
where not exists (select 1 from public.stock_items s where upper(s.code) = upper(v.code));

select count(*) as ajoutes from public.stock_items where code in ('STA-04','STA-05','STA-06','STA-07','STA-08','SAL-11','SAL-12');

-- ==================== 20261203000028_ayman_acces.sql ====================
-- =====================================================================
-- BOHEMIA OS : Ayman a les mêmes accès que Douae, surtout le stock.
-- Rejouable sans risque. Si Ayman n'a pas encore de compte, rien ne change.
-- =====================================================================

-- 1) Les mêmes cases cochées que Douae
insert into public.employee_permissions (employee_id, permission, granted)
select distinct on (a.id, ep.permission) a.id, ep.permission, ep.granted
from public.employees a
join public.employees d on d.first_name ilike 'doua%' and d.status = 'actif'
join public.employee_permissions ep on ep.employee_id = d.id
where a.first_name ilike 'ayman%' and a.status = 'actif'
on conflict (employee_id, permission) do update set granted = excluded.granted;

-- 2) Le stock (gérer + sortir/rentrer le matériel), les événements, les tâches, le calendrier
insert into public.employee_permissions (employee_id, permission, granted)
select a.id, p.key, true
from public.employees a
cross join (values ('stock.manage'), ('stock.move'), ('events.manage'), ('tasks.create'), ('calendar.view_all'), ('quotes.make')) as p(key)
where a.first_name ilike 'ayman%' and a.status = 'actif'
  and exists (select 1 from public.permissions where key = p.key)
on conflict (employee_id, permission) do update set granted = true;

-- ==================== 20261203000029_activites_stands.sql ====================
-- =====================================================================
-- BOHEMIA OS : Activités & stands par événement (animations, gonflables,
-- stands, ateliers créatifs) aux prix de la brochure Bohemia Birthdays.
-- - activity_catalog : la liste et les prix (modifiables par la propriétaire)
-- - event_activities : ce qui est choisi pour chaque événement (sans prix :
--   le montant est calculé depuis la liste, visible propriétaire + devis seulement)
-- Rejouable sans risque.
-- =====================================================================

create table if not exists public.activity_catalog (
  code text primary key,
  category text not null check (category in ('animation', 'gonflable', 'stand', 'atelier')),
  name text not null,
  emoji text,
  price numeric(12, 2),          -- stand : prix jusqu'à 20 pers. ; atelier : prix par enfant
  per_person numeric(12, 2) not null default 0,  -- stand : par personne au-delà de 20
  flat boolean not null default false,           -- atelier au forfait (painting board)
  from_price boolean not null default false,     -- « à partir de »
  sort_order int not null default 0,
  is_active boolean not null default true
);
alter table public.activity_catalog enable row level security;
drop policy if exists activity_catalog_read on public.activity_catalog;
create policy activity_catalog_read on public.activity_catalog for select to authenticated using (true);
drop policy if exists activity_catalog_write on public.activity_catalog;
create policy activity_catalog_write on public.activity_catalog for all to authenticated
  using (public.has_perm('finance.view')) with check (public.has_perm('finance.view'));

insert into public.activity_catalog (code, category, name, emoji, price, per_person, flat, from_price, sort_order) values
  ('dj', 'animation', 'Dj sonorisation + animateur (FR/EN)', '🎧', 3000, 0, false, false, 0),
  ('magic', 'animation', 'Magicien', '🎩', 1100, 0, false, false, 10),
  ('makeup', 'animation', 'Maquilleuse pro', '🎨', 850, 0, false, false, 20),
  ('jdance', 'animation', 'Just Dance', '🎵', 800, 0, false, false, 30),
  ('karaoke', 'animation', 'Karaoké', '🎤', 800, 0, false, false, 40),
  ('mascot', 'animation', 'Mascottes', '🧸', 900, 0, false, true, 50),
  ('giant', 'animation', 'Homme géant', '🎪', 1500, 0, false, false, 60),
  ('jongl', 'animation', 'Jongleurs (3 personnes)', '🤹', 3500, 0, false, false, 70),
  ('noel', 'animation', 'Père Noël', '🎅', 1200, 0, false, false, 80),
  ('noelch', 'animation', 'Père Noël avec sa chaise', '🎅', 1600, 0, false, false, 90),
  ('clown', 'animation', 'Clown', '🤡', 850, 0, false, false, 100),
  ('percu', 'animation', 'Groupe percussion', '🥁', 3000, 0, false, false, 110),
  ('spider', 'animation', 'Spider-Man show', '🕷️', 1000, 0, false, false, 120),
  ('batman', 'animation', 'Batman', '🦇', 900, 0, false, false, 130),
  ('bubble', 'animation', 'Spectacle bulles', '🫧', 2300, 0, false, false, 140),
  ('pinv', 'animation', 'Piñata 50 cm avec bâtonnet', '🪅', 400, 0, false, false, 150),
  ('chateau', 'gonflable', 'Château gonflable blanc ou rose', '🏰', 2000, 0, false, false, 160),
  ('toboggan', 'gonflable', 'Château gonflable blanc avec toboggan', '🏰', 2500, 0, false, false, 170),
  ('parcours', 'gonflable', 'Gonflable parcours 5 m × 3 m', '🧗', 1500, 0, false, false, 180),
  ('tobcoul', 'gonflable', 'Gonflable toboggan couleur', '🛝', 1500, 0, false, false, 190),
  ('bhouse', 'gonflable', 'Bubble House', '🫧', 2000, 0, false, false, 200),
  ('gballon', 'gonflable', 'Déco ballons sur le gonflable', '🎈', 500, 0, false, false, 210),
  ('tir', 'gonflable', 'Tir au but', '⚽', 1000, 0, false, false, 220),
  ('basket', 'gonflable', 'Basket-ball', '🏀', 950, 0, false, false, 230),
  ('tramp', 'gonflable', 'Trampoline 1,80 m de diamètre', '🤸', 1200, 0, false, false, 240),
  ('popcorn', 'stand', 'Stand pop-corn', '🍿', 1100, 50, false, false, 250),
  ('barbe', 'stand', 'Stand barbe à papa', '🍭', 1100, 50, false, false, 260),
  ('crepe', 'stand', 'Stand crêpe Nutella', '🥞', 2000, 80, false, false, 270),
  ('gaufre', 'stand', 'Stand gaufres', '🧇', 2000, 80, false, false, 280),
  ('wok', 'stand', 'Stand wok', '🥡', 2000, 100, false, false, 290),
  ('burger', 'stand', 'Stand burger', '🍔', 2700, 135, false, false, 300),
  ('chawarma', 'stand', 'Stand chawarma', '🌯', 2400, 120, false, false, 310),
  ('grill', 'stand', 'Stand grillade', '🍢', 3400, 170, false, false, 320),
  ('sushi', 'stand', 'Stand sushi', '🍣', 3200, 160, false, false, 330),
  ('poke', 'stand', 'Stand poké', '🥗', 3400, 170, false, false, 340),
  ('fromage', 'stand', 'Stand fromagerie', '🧀', 3500, 170, false, false, 350),
  ('tiramisu', 'stand', 'Stand tiramisu', '🍰', 3400, 170, false, false, 360),
  ('glace', 'stand', 'Stand glace', '🍦', 3500, 175, false, false, 370),
  ('peau', 'atelier', 'Peinture à l''eau sur papier', '🖌️', 150, 0, false, false, 380),
  ('pacry', 'atelier', 'Peinture acrylique sur toile', '🎨', 250, 0, false, false, 390),
  ('perlage', 'atelier', 'Perlage', '📿', 200, 0, false, false, 400),
  ('recyc', 'atelier', 'Recyclage', '♻️', 180, 0, false, false, 410),
  ('diy', 'atelier', 'Atelier DIY : casquette ou tote bag (au choix)', '🧢', 300, 0, false, false, 420),
  ('pbtable', 'atelier', 'Painting board sur table', '🖍️', 1500, 0, true, false, 430),
  ('pbmur', 'atelier', 'Painting board sur tableau 1,20 m × 1,60 m', '🖼️', 1500, 0, true, false, 440)
on conflict (code) do nothing;

create table if not exists public.event_activities (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  code text not null references public.activity_catalog (code) on delete cascade,
  qty int not null default 20 check (qty > 0),   -- personnes (stand) ou enfants (atelier) ; sinon 1
  note text,
  created_at timestamptz not null default now(),
  unique (event_id, code)
);
create index if not exists event_activities_event_idx on public.event_activities (event_id);
alter table public.event_activities enable row level security;
drop policy if exists event_activities_read on public.event_activities;
create policy event_activities_read on public.event_activities for select to authenticated using (true);
drop policy if exists event_activities_write on public.event_activities;
create policy event_activities_write on public.event_activities for all to authenticated
  using (public.has_perm('events.manage') or public.has_perm('quotes.make') or public.has_perm('finance.view'))
  with check (public.has_perm('events.manage') or public.has_perm('quotes.make') or public.has_perm('finance.view'));

-- ==================== 20261203000030_commandes_site.sql ====================
-- =====================================================================
-- BOHEMIA OS : les demandes du site Bohemia Birthdays arrivent ici.
-- Le site envoie la demande (en plus du WhatsApp) ; on la valide en un
-- toucher, ce qui crée l'événement avec ses activités et stands.
-- Seul le serveur (clé secrète) écrit les nouvelles demandes. Rejouable.
-- =====================================================================

create table if not exists public.web_orders (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique,
  status text not null default 'nouvelle' check (status in ('nouvelle', 'validee', 'refusee')),
  parent_name text,
  phone text,
  event_date date,
  time_start text,
  time_end text,
  place text,
  outside_casa boolean not null default false,
  pack text,
  kids int,
  child_name text,
  child_age text,
  theme text,
  acts jsonb not null default '[]'::jsonb,   -- [{ "code": "popcorn", "qty": 30 }]
  total_mad numeric(12, 2),
  message text,
  event_id uuid references public.events (id) on delete set null,
  handled_by uuid references public.employees (id) on delete set null,
  handled_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists web_orders_status_idx on public.web_orders (status, created_at desc);
alter table public.web_orders enable row level security;
drop policy if exists web_orders_read on public.web_orders;
create policy web_orders_read on public.web_orders for select to authenticated
  using (public.has_perm('finance.view') or public.has_perm('quotes.make') or public.has_perm('events.manage'));
drop policy if exists web_orders_update on public.web_orders;
create policy web_orders_update on public.web_orders for update to authenticated
  using (public.has_perm('finance.view') or public.has_perm('quotes.make') or public.has_perm('events.manage'))
  with check (public.has_perm('finance.view') or public.has_perm('quotes.make') or public.has_perm('events.manage'));

-- ==================== 20261203000031_agenda_types.sql ====================
-- =====================================================================
-- BOHEMIA OS : plus de sortes d'entrées dans l'agenda (chacune sa couleur)
-- rendez-vous, visite repérage, sortie pour achat, livraison, appel, rappel, note.
-- Rejouable sans risque.
-- =====================================================================
alter table public.agenda_entries drop constraint if exists agenda_entries_kind_check;
alter table public.agenda_entries add constraint agenda_entries_kind_check
  check (kind in ('rdv', 'reperage', 'achat', 'livraison', 'appel', 'rappel', 'note'));
alter table public.agenda_entries add column if not exists place text check (place is null or length(place) <= 200);

-- ==================== 20261203000032_extras.sql ====================
-- =====================================================================
-- BOHEMIA OS : « Extras » d'un événement : des lignes libres (ce qu'on
-- ajoute en plus, avec quantité) et une zone de notes.
-- Les prix des extras sont à part : propriétaire + « Faire les devis ».
-- Rejouable sans risque.
-- =====================================================================
alter table public.events add column if not exists extras_notes text;

create table if not exists public.event_extras (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  label text not null check (length(trim(label)) between 1 and 200),
  qty numeric(10, 2) not null default 1 check (qty > 0),
  note text check (note is null or length(note) <= 1000),
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists event_extras_event_idx on public.event_extras (event_id, sort_order);
alter table public.event_extras enable row level security;
drop policy if exists event_extras_read on public.event_extras;
create policy event_extras_read on public.event_extras for select to authenticated using (public.current_employee_id() is not null);
drop policy if exists event_extras_write on public.event_extras;
create policy event_extras_write on public.event_extras for all to authenticated
  using (public.has_perm('events.manage') or public.has_perm('quotes.make') or public.has_perm('finance.view'))
  with check (public.has_perm('events.manage') or public.has_perm('quotes.make') or public.has_perm('finance.view'));

create table if not exists public.event_extra_prices (
  extra_id uuid primary key references public.event_extras (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  unit_price numeric(12, 2) check (unit_price is null or unit_price >= 0)
);
alter table public.event_extra_prices enable row level security;
drop policy if exists event_extra_prices_all on public.event_extra_prices;
create policy event_extra_prices_all on public.event_extra_prices for all to authenticated
  using (public.has_perm('finance.view') or public.has_perm('quotes.make'))
  with check (public.has_perm('finance.view') or public.has_perm('quotes.make'));

-- ==================== 20261203000033_figurines.sql ====================
-- =====================================================================
-- BOHEMIA OS : Figurines par thème (Teddy Bear, Cirque, Licorne…)
-- Un dossier par thème, l'équipe y met les photos des figurines qu'on a.
-- Tout le monde voit et ajoute ; chacun retire ce qu'il a mis (Direction : tout).
-- Rejouable sans risque.
-- =====================================================================
create table if not exists public.figurine_themes (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 80),
  created_by uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now()
);
create unique index if not exists figurine_themes_name_uq on public.figurine_themes (lower(trim(name)));

create table if not exists public.figurine_photos (
  id uuid primary key default gen_random_uuid(),
  theme_id uuid not null references public.figurine_themes (id) on delete cascade,
  path text not null,
  caption text check (caption is null or length(caption) <= 200),
  created_by uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now()
);
create index if not exists figurine_photos_theme_idx on public.figurine_photos (theme_id, created_at);

alter table public.figurine_themes enable row level security;
alter table public.figurine_photos enable row level security;
drop policy if exists fig_themes_read on public.figurine_themes;
create policy fig_themes_read on public.figurine_themes for select to authenticated using (public.current_employee_id() is not null);
drop policy if exists fig_themes_insert on public.figurine_themes;
create policy fig_themes_insert on public.figurine_themes for insert to authenticated with check (public.current_employee_id() is not null);
drop policy if exists fig_themes_update on public.figurine_themes;
create policy fig_themes_update on public.figurine_themes for update to authenticated
  using (created_by = public.current_employee_id() or public.is_admin()) with check (true);
drop policy if exists fig_themes_delete on public.figurine_themes;
create policy fig_themes_delete on public.figurine_themes for delete to authenticated using (public.is_admin());

drop policy if exists fig_photos_read on public.figurine_photos;
create policy fig_photos_read on public.figurine_photos for select to authenticated using (public.current_employee_id() is not null);
drop policy if exists fig_photos_insert on public.figurine_photos;
create policy fig_photos_insert on public.figurine_photos for insert to authenticated with check (public.current_employee_id() is not null);
drop policy if exists fig_photos_delete on public.figurine_photos;
create policy fig_photos_delete on public.figurine_photos for delete to authenticated
  using (created_by = public.current_employee_id() or public.is_admin());

insert into storage.buckets (id, name, public, file_size_limit) values ('figurines', 'figurines', false, 15728640)
on conflict (id) do nothing;
drop policy if exists "figurines lecture" on storage.objects;
create policy "figurines lecture" on storage.objects for select to authenticated using (bucket_id = 'figurines');
drop policy if exists "figurines depot" on storage.objects;
create policy "figurines depot" on storage.objects for insert to authenticated with check (bucket_id = 'figurines');
drop policy if exists "figurines retrait" on storage.objects;
create policy "figurines retrait" on storage.objects for delete to authenticated using (bucket_id = 'figurines' and public.is_admin());

-- ==================== 20261203000034_stock_mustapha_ayman.sql ====================
-- =====================================================================
-- BOHEMIA OS : Moustafa (Mustapha) et Ayman peuvent ajouter et modifier
-- les articles du stock / matériel du dépôt (et sortir/rentrer le matériel).
-- Ayman reçoit aussi toutes les cases cochées de Moustafa.
-- La propriétaire reçoit une notification avec les noms trouvés.
-- Rejouable sans risque.
-- =====================================================================
insert into public.employee_permissions (employee_id, permission, granted)
select e.id, p.key, true
from public.employees e
cross join (values ('stock.manage'), ('stock.move'), ('purchases.manage')) as p(key)
where e.status = 'actif'
  and (e.first_name ilike 'mustap%' or e.first_name ilike 'moustap%' or e.first_name ilike 'mustaf%' or e.first_name ilike 'moustaf%' or e.first_name ilike 'ayman%')
  and exists (select 1 from public.permissions where key = p.key)
on conflict (employee_id, permission) do update set granted = true;

insert into public.employee_permissions (employee_id, permission, granted)
select distinct on (a.id, ep.permission) a.id, ep.permission, ep.granted
from public.employees a
join public.employees m on m.status = 'actif'
  and (m.first_name ilike 'mustap%' or m.first_name ilike 'moustap%' or m.first_name ilike 'mustaf%' or m.first_name ilike 'moustaf%')
join public.employee_permissions ep on ep.employee_id = m.id and ep.granted
where a.first_name ilike 'ayman%' and a.status = 'actif'
on conflict (employee_id, permission) do update set granted = true;

insert into public.notifications (recipient_id, kind, title, body, link, dedupe_key)
select o.employee_id, 'info', 'Accès stock donnés',
  coalesce((select 'Peuvent maintenant ajouter des articles au stock : ' || string_agg(e.first_name || coalesce(' ' || e.last_name, ''), ', ')
    from public.employees e where e.status = 'actif'
      and (e.first_name ilike 'mustap%' or e.first_name ilike 'moustap%' or e.first_name ilike 'mustaf%' or e.first_name ilike 'moustaf%' or e.first_name ilike 'ayman%')),
    'Personne trouvé : créez d''abord les comptes de Moustafa et Ayman dans Équipe.'),
  '/equipe', 'acces-stock-3dec'
from public.finance_owner o
on conflict do nothing;

-- ==================== 20261203000035_figurines_tri.sql ====================
-- =====================================================================
-- BOHEMIA OS : Figurines en 3 rubriques + « À trier »
-- - kind : theme (Lapin, Dior…), prenom (prénoms découpés réutilisables),
--   pancarte (pancartes des stands : pop-corn, barbe à papa…)
-- - une photo sans dossier = « À trier » : on l'envoie en vrac, on la range d'un toucher
-- Rejouable sans risque.
-- =====================================================================
alter table public.figurine_themes add column if not exists kind text not null default 'theme';
alter table public.figurine_themes drop constraint if exists figurine_themes_kind_check;
alter table public.figurine_themes add constraint figurine_themes_kind_check check (kind in ('theme', 'prenom', 'pancarte'));
drop index if exists public.figurine_themes_name_uq;
create unique index if not exists figurine_themes_kind_name_uq on public.figurine_themes (kind, lower(trim(name)));

alter table public.figurine_photos alter column theme_id drop not null;
drop policy if exists fig_photos_update on public.figurine_photos;
create policy fig_photos_update on public.figurine_photos for update to authenticated
  using (public.current_employee_id() is not null) with check (public.current_employee_id() is not null);

insert into public.figurine_themes (kind, name, created_by)
select v.kind, v.name, null from (values
  ('theme', 'Lapin'), ('theme', 'Coachella'), ('theme', 'Groovy'), ('theme', 'Princesse'), ('theme', 'Reine des Neiges (Elsa)'),
  ('theme', 'Dior'), ('theme', 'Dior bleu'), ('theme', 'Voiture chic'), ('theme', 'Hot Wheels'), ('theme', 'Stitch'),
  ('theme', 'Soleil'), ('theme', 'Film / Cinéma'), ('theme', 'K-pop'),
  ('pancarte', 'Pop-corn'), ('pancarte', 'Barbe à papa'), ('pancarte', 'Crêpes'), ('pancarte', 'Gaufres'), ('pancarte', 'Glace'),
  ('pancarte', 'Chawarma'), ('pancarte', 'Burger'), ('pancarte', 'Wok'), ('pancarte', 'Sushi'), ('pancarte', 'Grillade'),
  ('pancarte', 'Poké'), ('pancarte', 'Tiramisu'), ('pancarte', 'Fromagerie'), ('pancarte', 'Candy bar'), ('pancarte', 'Boissons')
) as v(kind, name)
where not exists (select 1 from public.figurine_themes t where t.kind = v.kind and lower(trim(t.name)) = lower(trim(v.name)));

-- ==================== 20261203000036_figurines_corrections.sql ====================
-- BOHEMIA OS : corrections du tri des figurines (3 déc, demandées par la propriétaire)
-- - Dior bleu = Dior : un seul thème « Dior »
-- - Cars = Hot Wheels : un seul thème « Hot Wheels »
-- - Lapin : on retire les photos importées le 3 déc (elles sont renvoyées triées : Lapin / Canard / Princesse)
do $$
declare d uuid; db uuid; hw uuid; ca uuid; la uuid;
begin
  select id into d  from public.figurine_themes where kind = 'theme' and lower(trim(name)) = 'dior';
  select id into db from public.figurine_themes where kind = 'theme' and lower(trim(name)) = 'dior bleu';
  if db is not null then
    if d is null then update public.figurine_themes set name = 'Dior' where id = db;
    else update public.figurine_photos set theme_id = d where theme_id = db; delete from public.figurine_themes where id = db; end if;
  end if;
  select id into hw from public.figurine_themes where kind = 'theme' and lower(trim(name)) = 'hot wheels';
  select id into ca from public.figurine_themes where kind = 'theme' and lower(trim(name)) = 'cars (flash mcqueen)';
  if ca is not null then
    if hw is null then update public.figurine_themes set name = 'Hot Wheels' where id = ca;
    else update public.figurine_photos set theme_id = hw where theme_id = ca; delete from public.figurine_themes where id = ca; end if;
  end if;
  select id into la from public.figurine_themes where kind = 'theme' and lower(trim(name)) = 'lapin';
  if la is not null then
    delete from public.figurine_photos
    where theme_id = la and path like '%/import-%' and created_at >= '2026-12-03 15:00+00' and created_at < '2026-12-03 15:30+00';
  end if;
end $$;

-- ==================== 20261203000037_figurines_cirque.sql ====================
-- BOHEMIA OS : la fenêtre mauve rayée va dans Princesse (3 déc). On retire les 2 photos Cirque importées le 3 déc ;
-- elles sont renvoyées triées (décor -> Cirque, fenêtre -> Princesse).
delete from public.figurine_photos p using public.figurine_themes t
where p.theme_id = t.id and t.kind = 'theme' and lower(trim(t.name)) = 'cirque'
  and p.path like '%/import-%' and p.created_at >= '2026-12-03 15:00+00' and p.created_at < '2026-12-03 15:30+00';

-- ==================== 20261203000038_fichiers_contrat_client.sql ====================
-- BOHEMIA OS : espace « Fichiers » (Oh My Box / Bohemia) et contrat client depuis l'événement (3 déc)
-- 1) shared_files : catalogues, fiches de prix, gabarits Oh My Box… partagés avec l'équipe.
--    « restricted » = fiche avec des prix : visible seulement par la propriétaire et les personnes qui font les devis.
-- 2) contracts : montant total et acompte saisis à la main (le contrat liste les prestations SANS prix).
--    Les personnes qui font les devis (Douae) peuvent aussi préparer les contrats.

create table if not exists public.shared_files (
  id uuid primary key default gen_random_uuid(),
  section text not null check (section in ('ohmybox', 'bohemia')),
  category text not null default 'autre' check (category in ('catalogue', 'prix', 'gabarit', 'contrat', 'autre')),
  title text not null check (length(trim(title)) between 1 and 160),
  path text not null unique,
  mime text,
  size_bytes bigint,
  restricted boolean not null default false,
  created_by uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now()
);
create index if not exists shared_files_section_idx on public.shared_files (section, category, created_at desc);
alter table public.shared_files enable row level security;

drop policy if exists shared_files_read on public.shared_files;
create policy shared_files_read on public.shared_files for select to authenticated
  using (public.current_employee_id() is not null and (not restricted or public.has_perm('finance.view') or public.has_perm('quotes.make')));
drop policy if exists shared_files_insert on public.shared_files;
create policy shared_files_insert on public.shared_files for insert to authenticated
  with check (public.current_employee_id() is not null and (not restricted or public.has_perm('finance.view') or public.has_perm('quotes.make')));
drop policy if exists shared_files_update on public.shared_files;
create policy shared_files_update on public.shared_files for update to authenticated
  using (created_by = public.current_employee_id() or public.is_admin())
  with check (not restricted or public.has_perm('finance.view') or public.has_perm('quotes.make'));
drop policy if exists shared_files_delete on public.shared_files;
create policy shared_files_delete on public.shared_files for delete to authenticated
  using (created_by = public.current_employee_id() or public.is_admin());

-- Stockage privé : les fichiers « prix » sont rangés sous prive/…
insert into storage.buckets (id, name, public, file_size_limit) values ('shared-files', 'shared-files', false, 52428800)
on conflict (id) do update set file_size_limit = 52428800;
drop policy if exists "fichiers lecture" on storage.objects;
create policy "fichiers lecture" on storage.objects for select to authenticated
  using (bucket_id = 'shared-files' and (name not like 'prive/%' or public.has_perm('finance.view') or public.has_perm('quotes.make')));
drop policy if exists "fichiers depot" on storage.objects;
create policy "fichiers depot" on storage.objects for insert to authenticated
  with check (bucket_id = 'shared-files' and public.current_employee_id() is not null
    and (name not like 'prive/%' or public.has_perm('finance.view') or public.has_perm('quotes.make')));
drop policy if exists "fichiers retrait" on storage.objects;
create policy "fichiers retrait" on storage.objects for delete to authenticated
  using (bucket_id = 'shared-files' and public.is_admin());

-- Contrat client
alter table public.contracts add column if not exists total_mad numeric(12,2);
alter table public.contracts add column if not exists deposit_mad numeric(12,2);
drop policy if exists contracts_all on public.contracts;
create policy contracts_all on public.contracts for all to authenticated
  using (public.has_perm('finance.view') or public.has_perm('quotes.make'))
  with check (public.has_perm('finance.view') or public.has_perm('quotes.make'));

-- ==================== 20261203000039_contrat_modele.sql ====================
-- BOHEMIA OS : contrat client sur le modèle de la propriétaire (« Contrat de prestation & location », 3 déc)
-- - contracts.fields : cases du contrat modifiées à la main (thème, horaires DJ, reprise matériel…)
-- - conditions 1 à 7 de son modèle : deviennent le texte par défaut, et remplacent l'ancien texte des contrats pas encore envoyés.
alter table public.contracts add column if not exists fields jsonb not null default '{}'::jsonb;

update public.company_settings set contract_terms = '1. Réservation et paiement. Réservation confirmée après signature et encaissement de 50 % du total. Solde de 50 % en espèces à la livraison, immédiatement avant le démarrage de l’événement, contre reçu. À défaut, le démarrage peut être suspendu après rappel au client.

2. Installation et horaires. Pour un anniversaire à 14 h : livraison et installation entre 9 h et 12 h, décor prêt au plus tard à 12 h ; DJ et animation de 14 h à 18 h. En été, pour un début à 15 h : fin à 19 h maximum. Toute autre plage est précisée ci-dessus ; prolongation uniquement sur accord écrit et tarif accepté.

3. Décor et stands. Le devis et le visuel référencés définissent les éléments et quantités inclus. Toute substitution significative ou prestation supplémentaire exige l’accord écrit du client. Les stands servent le nombre de personnes et la durée réservés ; tout dépassement est soumis à disponibilité et accord tarifaire préalable.

4. Location et restitution. Le matériel et les figurines restent la propriété de Bohemia Events, sauf vente expressément prévue. Une figurine peut être conservée avec accord préalable, au prix de **200 DH par figurine**. Aucun autre élément ne peut être emporté. Inventaire contradictoire à la remise et à la reprise ; perte ou casse imputable au client facturée au coût justifié de réparation ou remplacement, hors usure normale.

5. Accès et équipe. Le client assure un accès libre, un espace dégagé et les branchements convenus. Pour garantir un rendu soigné et respecter les délais, l’équipe dispose d’un espace de travail serein ; les demandes passent par un interlocuteur unique. En extérieur, une solution abritée est convenue en cas d’intempéries. Les enfants restent sous la surveillance d’un adulte responsable.

6. Gâteau et douceurs. Leur état apparent est vérifié ensemble à la remise ; les réserves sont notées immédiatement. Les consignes de conservation sont communiquées. Bohemia ne répond pas des dommages ultérieurs dus à la chaleur, au stockage ou aux manipulations du client ou de tiers ; ses propres fautes et défauts initiaux restent couverts. Allergies à signaler avant validation. Bougie offerte selon disponibilité, non garantie sauf mention au devis : prévoir une bougie de secours.

7. Modification, annulation et litige. Toute demande est faite par écrit ; report selon disponibilité et accord. En cas d’annulation du client, seuls les frais engagés non récupérables et prestations réalisées, justifiés, sont retenus ; le surplus est remboursé. Si Bohemia annule, les sommes des prestations non exécutées sont remboursées, sans limiter les droits légaux. En cas de force majeure, recherche d’un report ou règlement des prestations non exécutées selon la loi. Réclamation au contact indiqué ; recherche amiable, puis juridiction compétente. Droit marocain et droits impératifs du consommateur applicables.'
where contract_terms like 'Article 1 — Objet%';

update public.contracts set body = (select contract_terms from public.company_settings limit 1)
where status = 'brouillon' and body like 'Article 1 — Objet%'
  and (select contract_terms from public.company_settings limit 1) like '1. Réservation%';

-- ==================== 20261203000040_fiche_verrouillee.sql ====================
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

-- ==================== 20261203000041_pointage_horaire_sorties.sql ====================
-- BOHEMIA OS : pointage (3 déc, demandé par la propriétaire)
-- - Un seul horaire pour tout le monde : 9 h - 18 h avec 1 h de pause (samedi inchangé).
-- - La pause : l'employé choisit son heure, entre 11 h et 15 h (jamais en début ni en fin de journée). Non comptée.
-- - Les sorties ont un motif : pause, achat, déplacement, visite client, autre. Les sorties pour le travail comptent comme travaillées.

alter table public.work_schedules add column if not exists break_minutes int not null default 60 check (break_minutes between 0 and 180);
alter table public.work_schedules add column if not exists break_from time not null default '11:00';
alter table public.work_schedules add column if not exists break_to time not null default '15:00';
alter table public.time_punches add column if not exists motif text check (motif is null or motif in ('pause', 'achat', 'deplacement', 'visite_client', 'autre'));
alter table public.time_punches add column if not exists note text;

-- Horaire unique
update public.work_schedules set
  days = jsonb_set(jsonb_set(jsonb_set(jsonb_set(jsonb_set(coalesce(days, '{}'::jsonb),
    '{1}', '{"start":"09:00","end":"18:00"}'), '{2}', '{"start":"09:00","end":"18:00"}'), '{3}', '{"start":"09:00","end":"18:00"}'),
    '{4}', '{"start":"09:00","end":"18:00"}'), '{5}', '{"start":"09:00","end":"18:00"}'),
  break_minutes = 60, break_from = '11:00', break_to = '15:00'
where is_default;
update public.work_schedules set name = 'Horaire unique — 9h-18h, pause 1 h' where is_default
  and not exists (select 1 from public.work_schedules w2 where w2.name = 'Horaire unique — 9h-18h, pause 1 h' and not w2.is_default);
update public.employees set schedule_id = null where schedule_id is not null;

create or replace function public.recompute_attendance_day(p_employee uuid, p_date date)
returns void language plpgsql security definer set search_path = public as $$
declare
  sh record;
  p record;
  v_first timestamptz;
  v_last_out timestamptz;
  v_last_kind public.punch_kind;
  v_open timestamptz;
  v_worked int := 0;
  v_late int := 0;
  v_sched_start timestamptz;
  v_sched_minutes int := 0;
  v_status public.day_status;
  v_existing public.attendance_days;
begin
  select * into sh from public.scheduled_hours(p_employee, p_date);
  select * into v_existing from public.attendance_days where employee_id = p_employee and work_date = p_date;

  for p in
    select kind, punched_at, motif from public.time_punches
    where employee_id = p_employee and work_date = p_date and not voided
    order by punched_at
  loop
    if p.kind in ('arrivee', 'retour') then
      if v_first is null then v_first := p.punched_at; end if;
      if v_open is null then v_open := p.punched_at; end if;
    elsif p.kind = 'sortie' and coalesce(p.motif, 'pause') <> 'pause' and v_open is not null then
      -- sortie pour le travail (achat, déplacement, visite client…) : le temps dehors compte, on ne ferme pas
      null;
    elsif p.kind in ('sortie', 'depart') and v_open is not null then
      v_worked := v_worked + floor(extract(epoch from (p.punched_at - v_open)) / 60)::int;
      v_open := null;
      if p.kind = 'depart' then v_last_out := p.punched_at; end if;
    end if;
    v_last_kind := p.kind;
  end loop;

  -- aucun pointage valide : on supprime la synthèse sauf statut manuel
  if v_first is null then
    if v_existing.manual_status then
      update public.attendance_days set first_in = null, last_out = null, worked_minutes = 0,
        late_minutes = 0, overtime_minutes = 0, updated_at = now()
      where employee_id = p_employee and work_date = p_date;
    else
      delete from public.attendance_days where employee_id = p_employee and work_date = p_date;
    end if;
    return;
  end if;

  if sh.start_t is not null then
    v_sched_start := (p_date + sh.start_t) at time zone 'Africa/Casablanca';
    v_late := greatest(0, floor(extract(epoch from (v_first - v_sched_start)) / 60)::int);
    if v_late <= coalesce(sh.grace, 0) then v_late := 0; end if;
    v_sched_minutes := floor(extract(epoch from (sh.end_t - sh.start_t)) / 60)::int
      - case when extract(epoch from (sh.end_t - sh.start_t)) > 6 * 3600 then coalesce((select break_minutes from public.work_schedules where is_default limit 1), 60) else 0 end;
  end if;

  v_status := case
    when v_last_kind = 'depart' then 'journee_terminee'
    when v_last_kind = 'sortie' then 'sortie_autorisee'
    when v_late > 0 then 'en_retard'
    else 'a_l_heure'
  end;

  insert into public.attendance_days as a (employee_id, work_date, scheduled_start, scheduled_end, first_in, last_out,
    status, late_minutes, worked_minutes, overtime_minutes, updated_at)
  values (p_employee, p_date, sh.start_t, sh.end_t, v_first, v_last_out, v_status, v_late, v_worked,
    case when v_last_kind = 'depart' and v_sched_minutes > 0 then greatest(0, v_worked - v_sched_minutes) else 0 end, now())
  on conflict (employee_id, work_date) do update set
    scheduled_start = excluded.scheduled_start,
    scheduled_end = excluded.scheduled_end,
    first_in = excluded.first_in,
    last_out = excluded.last_out,
    status = case when a.manual_status then a.status else excluded.status end,
    late_minutes = excluded.late_minutes,
    worked_minutes = excluded.worked_minutes,
    overtime_minutes = excluded.overtime_minutes,
    updated_at = now();
end $$;

drop function if exists public.kiosk_punch(text, uuid, text, public.punch_kind, text);
create or replace function public.kiosk_punch(p_token text, p_employee uuid, p_pin text, p_kind public.punch_kind, p_ip text default null,
  p_motif text default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_kiosk public.kiosk_devices;
  v_pin public.employee_pins;
  v_last public.punch_kind;
  v_today date := public.local_today();
  v_now timestamptz := now();
  v_day public.attendance_days;
  v_emp public.employees;
  v_local time := (now() at time zone 'Africa/Casablanca')::time;
  v_ws public.work_schedules;
begin
  select * into v_kiosk from public.kiosk_devices
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and is_active;
  if v_kiosk.id is null then
    return jsonb_build_object('ok', false, 'error', 'Ce poste n''est pas autorisé pour le pointage.');
  end if;
  if v_kiosk.allowed_ip is not null and coalesce(p_ip, '') <> v_kiosk.allowed_ip then
    return jsonb_build_object('ok', false, 'error', 'Pointage refusé : réseau non autorisé.');
  end if;

  select * into v_emp from public.employees where id = p_employee and status = 'actif';
  if v_emp.id is null then
    return jsonb_build_object('ok', false, 'error', 'Employé introuvable ou inactif.');
  end if;

  select * into v_pin from public.employee_pins where employee_id = p_employee for update;
  if v_pin.employee_id is null then
    return jsonb_build_object('ok', false, 'error', 'Aucun code PIN défini. Contactez la direction.');
  end if;
  if v_pin.locked_until is not null and v_pin.locked_until > v_now then
    return jsonb_build_object('ok', false, 'error', 'Trop de tentatives. Réessayez dans quelques minutes.');
  end if;
  if extensions.crypt(p_pin, v_pin.pin_hash) <> v_pin.pin_hash then
    update public.employee_pins set
      failed_attempts = failed_attempts + 1,
      locked_until = case when failed_attempts + 1 >= 5 then v_now + interval '5 minutes' else null end
    where employee_id = p_employee;
    return jsonb_build_object('ok', false, 'error', 'Code PIN incorrect.');
  end if;
  update public.employee_pins set failed_attempts = 0, locked_until = null where employee_id = p_employee;

  select kind into v_last from public.time_punches
  where employee_id = p_employee and work_date = v_today and not voided
  order by punched_at desc limit 1;

  if p_kind = 'arrivee' and v_last is not null then
    return jsonb_build_object('ok', false, 'error', 'Arrivée déjà enregistrée aujourd''hui.');
  elsif p_kind = 'sortie' and (v_last is null or v_last not in ('arrivee', 'retour')) then
    return jsonb_build_object('ok', false, 'error', 'Vous devez être présent pour déclarer une sortie.');
  elsif p_kind = 'retour' and (v_last is distinct from 'sortie') then
    return jsonb_build_object('ok', false, 'error', 'Aucune sortie en cours.');
  elsif p_kind = 'depart' and (v_last is null or v_last not in ('arrivee', 'retour')) then
    return jsonb_build_object('ok', false, 'error', case when v_last = 'depart' then 'Départ déjà enregistré.' when v_last = 'sortie' then 'Pointez votre retour avant le départ.' else 'Aucune arrivée enregistrée aujourd''hui.' end);
  end if;

  -- Sortie : motif obligatoire ; la pause (1 h) se prend seulement dans la plage autorisée (ni en début ni en fin de journée)
  if p_kind = 'sortie' then
    if p_motif is null or p_motif not in ('pause', 'achat', 'deplacement', 'visite_client', 'autre') then
      return jsonb_build_object('ok', false, 'error', 'Choisissez le motif de la sortie.');
    end if;
    if p_motif = 'pause' then
      select * into v_ws from public.work_schedules where is_default limit 1;
      if v_local < coalesce(v_ws.break_from, '11:00'::time) or v_local > coalesce(v_ws.break_to, '15:00'::time) then
        return jsonb_build_object('ok', false, 'error', format('La pause se prend entre %s et %s.',
          to_char(coalesce(v_ws.break_from, '11:00'::time), 'HH24"h"MI'), to_char(coalesce(v_ws.break_to, '15:00'::time), 'HH24"h"MI')));
      end if;
      if exists (select 1 from public.time_punches where employee_id = p_employee and work_date = v_today and not voided and kind = 'sortie' and motif = 'pause') then
        return jsonb_build_object('ok', false, 'error', 'Pause déjà prise aujourd''hui.');
      end if;
    end if;
  end if;

  insert into public.time_punches (employee_id, work_date, kind, punched_at, source, kiosk_id, motif, note)
  values (p_employee, v_today, p_kind, v_now, 'kiosque', v_kiosk.id,
    case when p_kind = 'sortie' then p_motif end, case when p_kind = 'sortie' then nullif(trim(left(p_note, 200)), '') end);

  perform public.recompute_attendance_day(p_employee, v_today);
  select * into v_day from public.attendance_days where employee_id = p_employee and work_date = v_today;

  return jsonb_build_object(
    'ok', true,
    'employee', trim(v_emp.first_name || ' ' || v_emp.last_name),
    'kind', p_kind,
    'at', v_now,
    'status', v_day.status,
    'late_minutes', v_day.late_minutes,
    'worked_minutes', v_day.worked_minutes,
    'overtime_minutes', v_day.overtime_minutes
  );
end $$;
revoke execute on function public.kiosk_punch(text, uuid, text, public.punch_kind, text, text, text) from public, anon, authenticated;
grant execute on function public.kiosk_punch(text, uuid, text, public.punch_kind, text, text, text) to service_role;

-- ==================== 20261203000042_alerte_mobilier.sql ====================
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

-- ==================== 20261204000043_paie_attestations.sql ====================
-- BOHEMIA OS : bulletins de paie et demandes d'attestation (4 déc, demandés par la propriétaire)
-- - employee_payroll : salaire de base de chaque employé (propriétaire seule).
-- - payslips : un bulletin par employé et par mois. Calcul marocain (CNSS, AMO, frais pro, IR barème 2025).
--   Brouillon = propriétaire seule ; « publié » = l'employé voit et télécharge SON bulletin.
-- - employee_requests : attestation de travail / de salaire demandées par l'employé, générées par la propriétaire.
-- Aucun montant n'est visible par un autre employé.

-- ------------------------------------------------------------------ Salaire de chaque employé
create table if not exists public.employee_payroll (
  employee_id uuid primary key references public.employees (id) on delete cascade,
  base_gross numeric(12,2) not null default 0 check (base_gross >= 0),   -- salaire de base brut mensuel
  dependents int not null default 0 check (dependents between 0 and 6),  -- personnes à charge (IR)
  cnss boolean not null default true,                                    -- déclaré à la CNSS / AMO
  transport numeric(12,2) not null default 0 check (transport >= 0),     -- indemnité non imposable fixe
  updated_at timestamptz not null default now()
);
alter table public.employee_payroll enable row level security;
drop policy if exists payroll_owner on public.employee_payroll;
create policy payroll_owner on public.employee_payroll for all to authenticated
  using (public.has_perm('finance.view')) with check (public.has_perm('finance.view'));

-- ------------------------------------------------------------------ Calcul (une seule source de vérité)
-- Taux en vigueur (Maroc) : CNSS salarié 4,48 % plafonné à 6 000 DH ; AMO salarié 2,26 % ;
-- frais professionnels 35 % si brut imposable ≤ 6 500 DH/mois, sinon 25 %, plafond 2 916,67 DH/mois ;
-- IR barème 2025 (mensuel) ; 41,67 DH par personne à charge (6 max).
-- Employeur : CNSS 8,98 % plafonné ; allocations familiales 6,40 % ; formation pro 1,60 % ; AMO 4,11 %.
create or replace function public.payroll_calc(p_gross numeric, p_dependents int default 0, p_cnss boolean default true,
  p_non_taxable numeric default 0, p_deductions numeric default 0)
returns jsonb language plpgsql immutable as $$
declare
  g numeric := round(greatest(coalesce(p_gross, 0), 0), 2);
  cnss numeric := 0; amo numeric := 0; fp numeric; sni numeric; ir numeric; net numeric;
  e_cnss numeric := 0; e_af numeric := 0; e_tfp numeric := 0; e_amo numeric := 0;
begin
  if p_cnss then
    cnss := round(least(g, 6000) * 0.0448, 2);
    amo := round(g * 0.0226, 2);
    e_cnss := round(least(g, 6000) * 0.0898, 2);
    e_af := round(g * 0.064, 2);
    e_tfp := round(g * 0.016, 2);
    e_amo := round(g * 0.0411, 2);
  end if;
  fp := round(least(g * case when g <= 6500 then 0.35 else 0.25 end, 2916.67), 2);
  sni := greatest(g - cnss - amo - fp, 0);
  ir := case
    when sni <= 3333.33 then 0
    when sni <= 5000 then sni * 0.10 - 333.33
    when sni <= 6666.67 then sni * 0.20 - 833.33
    when sni <= 8333.33 then sni * 0.30 - 1500
    when sni <= 15000 then sni * 0.34 - 1833.33
    else sni * 0.37 - 2283.33 end;
  ir := round(greatest(ir - least(greatest(coalesce(p_dependents, 0), 0), 6) * 41.67, 0), 2);
  net := round(g - cnss - amo - ir + coalesce(p_non_taxable, 0) - coalesce(p_deductions, 0), 2);
  return jsonb_build_object(
    'gross', g, 'cnss', cnss, 'amo', amo, 'frais_pro', fp, 'net_taxable', round(sni, 2), 'ir', ir,
    'non_taxable', coalesce(p_non_taxable, 0), 'deductions', coalesce(p_deductions, 0), 'net', net,
    'employer_cnss', e_cnss, 'employer_af', e_af, 'employer_tfp', e_tfp, 'employer_amo', e_amo,
    'employer_total', e_cnss + e_af + e_tfp + e_amo);
end $$;

-- Brut nécessaire pour obtenir un net donné (recherche par dichotomie)
create or replace function public.payroll_gross_from_net(p_net numeric, p_dependents int default 0, p_cnss boolean default true)
returns numeric language plpgsql immutable as $$
declare lo numeric := 0; hi numeric := greatest(coalesce(p_net, 0), 0) * 2 + 1000; mid numeric; i int;
begin
  for i in 1..60 loop
    mid := (lo + hi) / 2;
    if (public.payroll_calc(mid, p_dependents, p_cnss) ->> 'net')::numeric < p_net then lo := mid; else hi := mid; end if;
  end loop;
  return round(hi, 2);
end $$;
grant execute on function public.payroll_calc(numeric, int, boolean, numeric, numeric) to authenticated;
grant execute on function public.payroll_gross_from_net(numeric, int, boolean) to authenticated;

-- ------------------------------------------------------------------ Bulletins
create table if not exists public.payslips (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees (id) on delete cascade,
  period date not null check (extract(day from period) = 1),            -- 1er du mois
  base_gross numeric(12,2) not null default 0,
  bonus numeric(12,2) not null default 0,          -- primes imposables
  overtime numeric(12,2) not null default 0,       -- heures supplémentaires (montant)
  non_taxable numeric(12,2) not null default 0,    -- transport, panier… (non imposable)
  deductions numeric(12,2) not null default 0,     -- avances, prêts
  days_worked numeric(5,2) not null default 26,
  dependents int not null default 0,
  cnss_on boolean not null default true,
  calc jsonb not null default '{}'::jsonb,         -- résultat de payroll_calc
  info jsonb not null default '{}'::jsonb,         -- copie : nom, CIN, CNSS, poste, embauche, RIB (au moment du bulletin)
  note text,
  status text not null default 'brouillon' check (status in ('brouillon', 'publie')),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (employee_id, period)
);
create index if not exists payslips_period_idx on public.payslips (period);
alter table public.payslips enable row level security;
drop policy if exists payslips_owner on public.payslips;
create policy payslips_owner on public.payslips for all to authenticated
  using (public.has_perm('finance.view')) with check (public.has_perm('finance.view'));
drop policy if exists payslips_self on public.payslips;
create policy payslips_self on public.payslips for select to authenticated
  using (status = 'publie' and employee_id = public.current_employee_id());

-- Recalcule un bulletin (et recopie les infos de l'employé tant qu'il est en brouillon)
create or replace function public.payslip_refresh()
returns trigger language plpgsql security definer set search_path = public as $$
declare e public.employees; p public.employee_private;
begin
  new.calc := public.payroll_calc(new.base_gross + new.bonus + new.overtime, new.dependents, new.cnss_on, new.non_taxable, new.deductions);
  new.updated_at := now();
  if new.status = 'brouillon' then
    select * into e from public.employees where id = new.employee_id;
    select * into p from public.employee_private where employee_id = new.employee_id;
    new.info := jsonb_build_object('first_name', e.first_name, 'last_name', e.last_name, 'job_title', e.job_title,
      'hire_date', e.hire_date, 'cin', p.cin, 'cnss_number', p.cnss_number, 'rib', p.bank_rib, 'contract', p.contract_type,
      'address', p.address);
  end if;
  return new;
end $$;
drop trigger if exists t_payslip_refresh on public.payslips;
create trigger t_payslip_refresh before insert or update on public.payslips for each row execute function public.payslip_refresh();

-- Prépare les bulletins d'un mois pour tous les employés actifs qui ont un salaire (sans toucher aux bulletins déjà publiés)
create or replace function public.payslips_prepare(p_period date)
returns int language plpgsql security definer set search_path = public as $$
declare v_period date := date_trunc('month', p_period)::date; n int;
begin
  if public.current_employee_id() is not null and not public.has_perm('finance.view') then raise exception 'Réservé à la propriétaire'; end if;
  insert into public.payslips (employee_id, period, base_gross, non_taxable, dependents, cnss_on)
  select ep.employee_id, v_period, ep.base_gross, ep.transport, ep.dependents, ep.cnss
  from public.employee_payroll ep join public.employees e on e.id = ep.employee_id
  where e.status = 'actif' and ep.base_gross > 0
  on conflict (employee_id, period) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.payslips_prepare(date) from public, anon;
grant execute on function public.payslips_prepare(date) to authenticated;

-- Publier : les employés voient leur bulletin et reçoivent une notification
create or replace function public.payslips_publish(p_ids uuid[])
returns int language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  if not public.has_perm('finance.view') then raise exception 'Réservé à la propriétaire'; end if;
  for r in update public.payslips set status = 'publie', published_at = now()
           where id = any(p_ids) and status = 'brouillon' returning id, employee_id, period loop
    perform public.notify(r.employee_id, 'bulletin_paie', 'Votre bulletin de paie est prêt',
      to_char(r.period, 'MM/YYYY'), '/paie/' || r.id, 'bulletin:' || r.id);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.payslips_publish(uuid[]) from public, anon;
grant execute on function public.payslips_publish(uuid[]) to authenticated;

-- Le 25 de chaque mois à 8 h : préparer les bulletins du mois et prévenir la propriétaire
create or replace function public.payslips_monthly()
returns void language plpgsql security definer set search_path = public as $$
declare n int; v_to uuid;
begin
  n := public.payslips_prepare(public.local_today());
  for v_to in select employee_id from public.finance_owner loop
    perform public.notify(v_to, 'bulletins_a_verifier', 'Bulletins de paie du mois à vérifier',
      n || ' bulletin(s) préparé(s). Vérifiez, puis publiez.', '/paie', 'bulletins:' || to_char(public.local_today(), 'YYYY-MM'));
  end loop;
end $$;
revoke execute on function public.payslips_monthly() from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'bohemia-bulletins';
    perform cron.schedule('bohemia-bulletins', '0 7 25 * *', 'select public.payslips_monthly()');
  end if;
end $$;

-- ------------------------------------------------------------------ Demandes d'attestation
create table if not exists public.employee_requests (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees (id) on delete cascade default public.current_employee_id(),
  kind text not null check (kind in ('attestation_travail', 'attestation_salaire')),
  note text check (note is null or length(note) <= 500),
  status text not null default 'en_attente' check (status in ('en_attente', 'prete', 'refusee')),
  doc jsonb not null default '{}'::jsonb,           -- contenu figé de l'attestation (nom, CIN, poste, salaire…)
  created_at timestamptz not null default now(),
  done_by uuid references public.employees (id) on delete set null,
  done_at timestamptz
);
create index if not exists employee_requests_emp_idx on public.employee_requests (employee_id, created_at desc);
alter table public.employee_requests enable row level security;
drop policy if exists ereq_read on public.employee_requests;
create policy ereq_read on public.employee_requests for select to authenticated
  using (employee_id = public.current_employee_id() or public.has_perm('finance.view') or public.is_admin());
drop policy if exists ereq_insert on public.employee_requests;
create policy ereq_insert on public.employee_requests for insert to authenticated
  with check (employee_id = public.current_employee_id() and status = 'en_attente' and doc = '{}'::jsonb);

create or replace function public.employee_request_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_to uuid; v_name text;
begin
  select trim(first_name || ' ' || coalesce(last_name, '')) into v_name from public.employees where id = new.employee_id;
  for v_to in select employee_id from public.finance_owner loop
    perform public.notify(v_to, 'demande_attestation',
      case new.kind when 'attestation_salaire' then 'Attestation de salaire demandée' else 'Attestation de travail demandée' end,
      v_name, '/demandes/' || new.id);
  end loop;
  return new;
end $$;
drop trigger if exists t_ereq_notify on public.employee_requests;
create trigger t_ereq_notify after insert on public.employee_requests for each row execute function public.employee_request_notify();

-- Générer l'attestation (propriétaire) : on fige les informations, l'employé peut l'imprimer
create or replace function public.employee_request_generate(p_id uuid, p_accept boolean default true)
returns void language plpgsql security definer set search_path = public as $$
declare r public.employee_requests; e public.employees; p public.employee_private; pay public.employee_payroll; c public.company_settings;
begin
  if not public.has_perm('finance.view') then raise exception 'Réservé à la propriétaire'; end if;
  select * into r from public.employee_requests where id = p_id for update;
  if r.id is null then raise exception 'Demande introuvable'; end if;
  if not p_accept then
    update public.employee_requests set status = 'refusee', done_by = public.current_employee_id(), done_at = now() where id = p_id;
  else
    select * into e from public.employees where id = r.employee_id;
    select * into p from public.employee_private where employee_id = r.employee_id;
    select * into pay from public.employee_payroll where employee_id = r.employee_id;
    select * into c from public.company_settings limit 1;
    update public.employee_requests set status = 'prete', done_by = public.current_employee_id(), done_at = now(),
      doc = jsonb_build_object(
        'first_name', e.first_name, 'last_name', e.last_name, 'job_title', e.job_title, 'hire_date', e.hire_date,
        'cin', p.cin, 'cnss_number', p.cnss_number, 'contract', p.contract_type,
        'gross', case when r.kind = 'attestation_salaire' then pay.base_gross end,
        'net', case when r.kind = 'attestation_salaire' and pay.base_gross is not null
                    then (public.payroll_calc(pay.base_gross, pay.dependents, pay.cnss) ->> 'net')::numeric end,
        'company', c.legal_name, 'address', c.address, 'ice', c.ice, 'rc', c.rc,
        'signatory', c.signatory, 'date', public.local_today())
    where id = p_id;
  end if;
  perform public.notify(r.employee_id, 'attestation_prete',
    case when p_accept then 'Votre attestation est prête' else 'Demande d''attestation refusée' end, null, '/demandes/' || p_id);
end $$;
revoke execute on function public.employee_request_generate(uuid, boolean) from public, anon;
grant execute on function public.employee_request_generate(uuid, boolean) to authenticated;

-- ==================== 20261204000044_paie_modele_sage.sql ====================
-- BOHEMIA OS : bulletin de paie sur le modèle Sage de la propriétaire (4 déc)
-- - Salaire de base = SMIG journalier × jours (26 = mois complet) ; SMIG mensuel réglable (Paramètres).
-- - Indemnités non imposables séparées : transport (500 DH max exonérés) et panier.
-- - Prime d'ancienneté légale (5 % dès 2 ans, 10 % 5 ans, 15 % 12 ans, 20 % 20 ans, 25 % 25 ans).
-- - Arrondi du mois : le net payé est arrondi au dirham supérieur.
-- - « Depuis le net » : le net voulu est atteint avec la base au SMIG, puis transport, puis panier, puis base au-dessus du SMIG.

alter table public.company_settings add column if not exists smig_monthly numeric(10,2) not null default 3266.10;
alter table public.employee_payroll add column if not exists panier numeric(12,2) not null default 0 check (panier >= 0);
alter table public.employee_payroll add column if not exists net_target numeric(12,2);
alter table public.payslips add column if not exists transport numeric(12,2) not null default 0;
alter table public.payslips add column if not exists panier numeric(12,2) not null default 0;
alter table public.payslips add column if not exists seniority numeric(12,2) not null default 0;
alter table public.payslips add column if not exists seniority_pct numeric(5,2) not null default 0;
alter table public.payslips add column if not exists hours numeric(6,2) not null default 191;

create or replace function public.seniority_pct(p_hire date, p_at date)
returns numeric language sql immutable as $$
  select case when p_hire is null then 0
    else (select case when y >= 25 then 25 when y >= 20 then 20 when y >= 12 then 15 when y >= 5 then 10 when y >= 2 then 5 else 0 end
          from (select extract(year from age(p_at, p_hire))::int as y) t) end
$$;

-- Répartition d'un net voulu : base, transport, panier (taux d'ancienneté p_pct appliqué à la base)
create or replace function public.payroll_from_net(p_net numeric, p_dependents int default 0, p_cnss boolean default true, p_pct numeric default 0)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare smig numeric; base numeric; n0 numeric; gap numeric; tr numeric := 0; pa numeric := 0; g numeric; cap_panier numeric;
begin
  smig := coalesce((select smig_monthly from public.company_settings limit 1), 3266.10);
  cap_panier := round(smig / 191 * 2 * 26, 2);     -- panier exonéré : 2 × SMIG horaire par jour travaillé
  base := smig;
  n0 := (public.payroll_calc(base * (1 + p_pct / 100), p_dependents, p_cnss) ->> 'net')::numeric;
  gap := p_net - n0;
  if gap <= 0 then
    g := public.payroll_gross_from_net(p_net, p_dependents, p_cnss);
    return jsonb_build_object('base_gross', round(g / (1 + p_pct / 100), 2), 'transport', 0, 'panier', 0);
  end if;
  tr := least(500, gap);
  pa := least(cap_panier, gap - tr);
  if gap - tr - pa > 0.005 then
    g := public.payroll_gross_from_net(p_net - tr - pa, p_dependents, p_cnss);
    base := g / (1 + p_pct / 100);
  end if;
  return jsonb_build_object('base_gross', round(base, 2), 'transport', round(tr, 2), 'panier', round(pa, 2));
end $$;
grant execute on function public.payroll_from_net(numeric, int, boolean, numeric) to authenticated;
grant execute on function public.seniority_pct(date, date) to authenticated;

-- Recalcul du bulletin (remplace la version précédente)
create or replace function public.payslip_refresh()
returns trigger language plpgsql security definer set search_path = public as $$
declare e public.employees; p public.employee_private; v_calc jsonb; v_net numeric; v_paid numeric; v_base numeric;
begin
  select * into e from public.employees where id = new.employee_id;
  if new.status = 'brouillon' then
    new.seniority_pct := public.seniority_pct(e.hire_date, (new.period + interval '1 month - 1 day')::date);
  end if;
  -- 26 jours = mois complet ; moins de jours = salaire au prorata
  v_base := round(new.base_gross * least(coalesce(new.days_worked, 26), 26) / 26, 2);
  new.seniority := round(v_base * new.seniority_pct / 100, 2);
  new.non_taxable := coalesce(new.transport, 0) + coalesce(new.panier, 0);
  v_calc := public.payroll_calc(v_base + new.seniority + new.bonus + new.overtime, new.dependents, new.cnss_on, new.non_taxable, new.deductions);
  v_net := (v_calc ->> 'net')::numeric;
  v_paid := ceil(v_net);
  new.calc := v_calc || jsonb_build_object('base_paid', v_base, 'arrondi', round(v_paid - v_net, 2), 'net_paid', v_paid,
    'charges_salariales', (v_calc ->> 'cnss')::numeric + (v_calc ->> 'amo')::numeric,
    'total_brut', (v_calc ->> 'gross')::numeric + new.non_taxable);
  new.updated_at := now();
  if new.status = 'brouillon' then
    select * into p from public.employee_private where employee_id = new.employee_id;
    new.info := jsonb_build_object('first_name', e.first_name, 'last_name', e.last_name, 'job_title', e.job_title,
      'hire_date', e.hire_date, 'cin', p.cin, 'cnss_number', p.cnss_number, 'rib', p.bank_rib, 'contract', p.contract_type,
      'address', p.address, 'matricule', lpad((select count(*) from public.employees x where x.created_at <= e.created_at)::text, 3, '0'));
  end if;
  return new;
end $$;

create or replace function public.payslips_prepare(p_period date)
returns int language plpgsql security definer set search_path = public as $$
declare v_period date := date_trunc('month', p_period)::date; n int;
begin
  if public.current_employee_id() is not null and not public.has_perm('finance.view') then raise exception 'Réservé à la propriétaire'; end if;
  insert into public.payslips (employee_id, period, base_gross, transport, panier, dependents, cnss_on)
  select ep.employee_id, v_period, ep.base_gross, ep.transport, ep.panier, ep.dependents, ep.cnss
  from public.employee_payroll ep join public.employees e on e.id = ep.employee_id
  where e.status = 'actif' and ep.base_gross > 0
  on conflict (employee_id, period) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- ==================== 20261204000045_fiche_employe_adresses.sql ====================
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

-- ==================== 20261204000046_rita_fiches.sql ====================
-- Rita peut voir et remplir les fiches employés complètes (adresses, CIN, urgence, documents, actif/inactif).
-- La paie et les chiffres restent réservés à la propriétaire.

insert into public.permissions (key, label, module, sort_order)
values ('employees.private', 'Voir et remplir les fiches complètes (CIN, adresses, documents)', 'Équipe', 15)
on conflict (key) do nothing;

insert into public.employee_permissions (employee_id, permission, granted)
select e.id, p.k, true from public.employees e
cross join (values ('employees.private'), ('employees.manage')) p(k)
where e.status = 'actif' and e.first_name ilike 'rita%'
on conflict (employee_id, permission) do update set granted = true;

drop policy if exists emp_private_admin on public.employee_private;
create policy emp_private_admin on public.employee_private for all to authenticated
  using (public.is_admin() or public.has_perm('employees.private'))
  with check (public.is_admin() or public.has_perm('employees.private'));

do $$
declare n int; o uuid;
begin
  select count(*) into n from public.employee_permissions where permission = 'employees.private' and granted;
  for o in select employee_id from public.finance_owner loop
    perform public.notify(o, 'acces', 'Accès fiches employés',
      case when n > 0 then 'Rita peut maintenant voir et remplir les fiches complètes.'
           else 'Rita introuvable : ouvrez sa fiche dans Équipe, cochez « Voir et remplir les fiches complètes ».' end,
      '/equipe', 'acces-rita-4dec');
  end loop;
end $$;

-- ==================== 20261204000047_reprise_adresses_notes.sql ====================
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

-- ==================== 20261204000048_paie_rattrapage_rita.sql ====================
-- 1) Paie : un bulletin tient compte de la date d'entrée (pas de bulletin avant, mois d'entrée au prorata),
--    et on peut préparer les mois passés pour un employé (de … à …).
-- 2) Rita : accès aux fiches complètes, recherche plus large de son compte.

create or replace function public.payroll_days_in_month(p_hire date, p_period date)
returns int language sql immutable as $$
  -- jours ouvrables (lundi à samedi) de la date d'entrée à la fin du mois, 26 au plus
  select case
    when p_hire is null or p_hire <= p_period then 26
    else least(26, (select count(*)::int from generate_series(p_hire, (p_period + interval '1 month - 1 day')::date, interval '1 day') d
                    where extract(isodow from d) < 7))
  end
$$;

create or replace function public.payslips_prepare_for(p_period date, p_employee uuid)
returns int language plpgsql security definer set search_path = public as $$
declare v_period date := date_trunc('month', p_period)::date; n int;
begin
  if public.current_employee_id() is not null and not public.has_perm('finance.view') then raise exception 'Réservé à la propriétaire'; end if;
  insert into public.payslips (employee_id, period, base_gross, transport, panier, dependents, cnss_on, days_worked)
  select ep.employee_id, v_period, ep.base_gross, ep.transport, ep.panier, ep.dependents, ep.cnss,
         public.payroll_days_in_month(e.hire_date, v_period)
  from public.employee_payroll ep join public.employees e on e.id = ep.employee_id
  where e.status = 'actif' and ep.base_gross > 0
    and (p_employee is null or e.id = p_employee)
    and (e.hire_date is null or e.hire_date <= (v_period + interval '1 month - 1 day')::date)
  on conflict (employee_id, period) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.payslips_prepare(p_period date)
returns int language sql security definer set search_path = public as $$
  select public.payslips_prepare_for(p_period, null)
$$;

create or replace function public.payslips_prepare_range(p_employee uuid, p_from date, p_to date)
returns int language plpgsql security definer set search_path = public as $$
declare m date; n int := 0;
begin
  if public.current_employee_id() is not null and not public.has_perm('finance.view') then raise exception 'Réservé à la propriétaire'; end if;
  for m in select generate_series(date_trunc('month', p_from), date_trunc('month', p_to), interval '1 month')::date loop
    n := n + public.payslips_prepare_for(m, p_employee);
  end loop;
  return n;
end $$;
grant execute on function public.payslips_prepare_range(uuid, date, date) to authenticated;
grant execute on function public.payslips_prepare_for(date, uuid) to authenticated;

-- Rita (prénom, nom ou e-mail)
insert into public.employee_permissions (employee_id, permission, granted)
select e.id, p.k, true from public.employees e
cross join (values ('employees.private'), ('employees.manage'), ('employees.view')) p(k)
where (e.first_name || ' ' || coalesce(e.last_name, '') || ' ' || coalesce(e.email, '')) ilike '%rita%'
  and exists (select 1 from public.permissions where key = p.k)
on conflict (employee_id, permission) do update set granted = true;

do $$
declare n int; who text; o uuid;
begin
  select count(*), string_agg(distinct e.first_name || ' ' || coalesce(e.last_name, '') || ' (' || e.status || case when e.user_id is null then ', sans compte' else '' end || ')', ', ')
    into n, who
  from public.employee_permissions ep join public.employees e on e.id = ep.employee_id
  where ep.permission = 'employees.private' and ep.granted;
  for o in select employee_id from public.finance_owner loop
    perform public.notify(o, 'acces', 'Accès fiches complètes',
      case when n > 0 then 'Accès donné à : ' || who || '. Elle doit se déconnecter puis se reconnecter.'
           else 'Rita introuvable dans Équipe : ouvrez sa fiche, carte « Rôle et permissions », cochez « Voir et remplir les fiches complètes ».' end,
      '/equipe', 'acces-rita-4dec-2');
  end loop;
end $$;

-- ==================== 20261204000049_deadline_crea.sql ====================
-- Deadline « créa » pour l'infographiste responsable d'un événement (4 déc, demandé par la propriétaire).
-- Dès qu'un infographiste est mis sur un événement : une tâche « Créa » avec échéance :
--   événement à plus d'une semaine → 24 h ; à une semaine ou moins → le jour même (23 h 59).
-- À faire : maquette, validation avec la direction, envoi dans l'appli, sélection du matériel.
-- La tâche se termine toute seule quand : un design est envoyé ET validé, ET du matériel est sélectionné.
-- Alertes : 2 h avant l'échéance (infographiste), en retard (infographiste + propriétaire + direction).

alter table public.tasks add column if not exists kind text;
create index if not exists tasks_kind_idx on public.tasks (kind) where kind is not null;

create or replace function public.crea_due_local(p_event_date date, p_from timestamptz default now())
returns timestamp language sql stable as $$
  select case
    when p_event_date - (p_from at time zone 'Africa/Casablanca')::date > 7 then (p_from at time zone 'Africa/Casablanca') + interval '24 hours'
    else (p_from at time zone 'Africa/Casablanca')::date + time '23:59'
  end
$$;

create or replace function public.crea_task_on_assign()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_ev public.events; v_due timestamp;
begin
  if new.role <> 'infographiste' or new.employee_id is null then return new; end if;
  select * into v_ev from public.events where id = new.event_id;
  if v_ev.id is null or v_ev.event_date < (now() at time zone 'Africa/Casablanca')::date then return new; end if;
  if exists (select 1 from public.tasks where kind = 'crea' and event_id = new.event_id and assignee_id = new.employee_id) then return new; end if;
  v_due := public.crea_due_local(v_ev.event_date);
  insert into public.tasks (title, description, assignee_id, event_id, priority, due_date, due_time, requires_validation, auto_generated, kind, created_by)
  values ('Créa : ' || v_ev.name || ' (tu es responsable)',
    'Avant le ' || to_char(v_due, 'DD/MM à HH24:MI') || E' :\n1. Créer la maquette\n2. La valider avec la direction\n3. L''envoyer dans l''appli (Design de l''événement)\n4. Sélectionner le matériel\n\nLa tâche se termine toute seule quand le design est validé et le matériel choisi.',
    new.employee_id, new.event_id, case when v_ev.event_date - (now() at time zone 'Africa/Casablanca')::date <= 7 then 'urgente' else 'haute' end::public.task_priority,
    v_due::date, v_due::time, false, true, 'crea', coalesce(new.created_by, public.current_employee_id()));
  return new;
end $$;
drop trigger if exists t_crea_task on public.event_assignments;
create trigger t_crea_task after insert or update of role, employee_id on public.event_assignments for each row execute function public.crea_task_on_assign();

-- Terminée toute seule : design envoyé + validé (infographiste/direction ou cliente) + matériel sélectionné
create or replace function public.crea_check(p_event uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.design_proofs where event_id = p_event and status <> 'annule' and (graphic_ok_at is not null or status = 'valide'))
     and exists (select 1 from public.event_items where event_id = p_event) then
    update public.tasks set status = 'termine', completed_at = now()
     where kind = 'crea' and event_id = p_event and status not in ('termine', 'valide');
  end if;
end $$;

create or replace function public.crea_check_trg()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.crea_check(new.event_id);
  return new;
end $$;
drop trigger if exists t_crea_check on public.design_proofs;
create trigger t_crea_check after insert or update on public.design_proofs for each row execute function public.crea_check_trg();
drop trigger if exists t_crea_check on public.event_items;
create trigger t_crea_check after insert on public.event_items for each row execute function public.crea_check_trg();

-- Alertes (toutes les 15 minutes)
create or replace function public.crea_alerts()
returns int language plpgsql security definer set search_path = public as $$
declare r record; v_to uuid; v_now timestamp := now() at time zone 'Africa/Casablanca'; n int := 0; v_due timestamp;
begin
  for r in select t.*, e.name as ev_name, coalesce(em.first_name, '—') as who
           from public.tasks t join public.events e on e.id = t.event_id left join public.employees em on em.id = t.assignee_id
           where t.kind = 'crea' and t.status not in ('termine', 'valide') and t.due_date is not null loop
    v_due := r.due_date + coalesce(r.due_time, time '23:59');
    if v_due > v_now and v_due - v_now <= interval '2 hours' then
      perform public.notify(r.assignee_id, 'crea_rappel', 'Plus que 2 h pour la créa : ' || r.ev_name,
        'Maquette validée + matériel choisi avant ' || to_char(v_due, 'HH24:MI') || '.', '/evenements/' || r.event_id, 'crea-rappel:' || r.id);
    elsif v_due <= v_now then
      perform public.notify(r.assignee_id, 'crea_retard', 'Créa en retard : ' || r.ev_name,
        'L''échéance était le ' || to_char(v_due, 'DD/MM à HH24:MI') || '.', '/evenements/' || r.event_id, 'crea-retard:' || r.id);
      for v_to in select employee_id from public.finance_owner
                  union select id from public.employees where role = 'admin' and status = 'actif' loop
        if v_to is distinct from r.assignee_id then
          perform public.notify(v_to, 'crea_retard', 'Créa en retard : ' || r.ev_name,
            'Responsable : ' || r.who || ' · échéance ' || to_char(v_due, 'DD/MM à HH24:MI') || '.', '/evenements/' || r.event_id, 'crea-retard:' || r.id);
        end if;
      end loop;
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke execute on function public.crea_alerts() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('bohemia-crea') where exists (select 1 from cron.job where jobname = 'bohemia-crea');
    perform cron.schedule('bohemia-crea', '*/15 * * * *', 'select public.crea_alerts()');
  end if;
end $$;

-- ==================== 20261204000050_fiche_prestataire.sql ====================
-- Fiche par prestataire : prénom et âge de l'enfant, thème de l'événement (anniversaires).
alter table public.events add column if not exists child_name text;
alter table public.events add column if not exists child_age text;
alter table public.events add column if not exists theme text;

-- Reprise depuis les demandes du site déjà validées
update public.events e set
  child_name = coalesce(e.child_name, w.child_name),
  child_age = coalesce(e.child_age, w.child_age),
  theme = coalesce(e.theme, w.theme)
from public.web_orders w
where w.event_id = e.id and (w.child_name is not null or w.child_age is not null or w.theme is not null);

-- ==================== 20261204000051_fiche_enfant_reprise.sql ====================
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

-- ==================== 20261204000052_stand_bonbons.sql ====================
-- Stand bonbons (4 déc) : 2200 DH jusqu'à 20 personnes, puis un prix par personne en plus (réglable dans la liste des activités).
insert into public.activity_catalog (code, category, name, emoji, price, per_person, sort_order)
values ('bonbons', 'stand', 'Stand bonbons', '🍬', 2200, 500, 265)
on conflict (code) do nothing;

-- Ajouté à l'anniversaire de Céliane / Selyan (à venir) pour 20 enfants
do $$
declare n int; names text; o uuid;
begin
  with ev as (
    select id, name from public.events
    where event_date >= (now() at time zone 'Africa/Casablanca')::date
      and (name ~* '[cs][eé]l[iy]a?n' or coalesce(child_name, '') ~* '[cs][eé]l[iy]a?n')
  ), ins as (
    insert into public.event_activities (event_id, code, qty, note)
    select id, 'bonbons', 20, '20 enfants' from ev
    on conflict (event_id, code) do nothing
    returning event_id
  )
  select count(*), string_agg(ev.name, ', ') into n, names from ins join ev on ev.id = ins.event_id;
  for o in select employee_id from public.finance_owner loop
    perform public.notify(o, 'stand', 'Stand bonbons',
      case when n > 0 then 'Ajouté pour 20 enfants à : ' || names || '.'
           else 'Anniversaire de Céliane introuvable : ajoutez le stand bonbons depuis l''événement (Activités & stands).' end,
      '/evenements', 'stand-bonbons-4dec');
  end loop;
end $$;

-- ==================== 20261204000053_stand_bonbons_prix.sql ====================
-- Stand bonbons : 55 DH par personne au-delà de 20 (confirmé par la propriétaire le 4 déc).
update public.activity_catalog set per_person = 55 where code = 'bonbons';

-- ==================== 20261204000054_paie_net_exact.sql ====================
-- Paie (4 déc) : le net donné par la propriétaire est EXACTEMENT le « Net à payer » en bas du bulletin.
-- Chaque bulletin garde son net voulu (net_target). Au calcul : base au SMIG (au prorata des jours),
-- prime d'ancienneté du mois, transport puis panier (non imposables), puis base au-dessus du SMIG ;
-- les centimes qui restent vont dans le panier, pour tomber juste. Mois incomplet : net voulu × jours / 26.
-- Sans net voulu (vide) : calcul classique à partir de la base saisie.

alter table public.payslips add column if not exists net_target numeric(12,2);

create or replace function public.payslip_refresh()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  e public.employees; p public.employee_private; v_calc jsonb; v_net numeric; v_paid numeric; v_base numeric;
  smig numeric; d numeric; f numeric; pct numeric; target numeric; n0 numeric; gap numeric; tr numeric; pa numeric; g numeric; extra numeric; res numeric;
begin
  select * into e from public.employees where id = new.employee_id;
  if new.status = 'brouillon' then
    new.seniority_pct := public.seniority_pct(e.hire_date, (new.period + interval '1 month - 1 day')::date);
  end if;
  d := least(coalesce(new.days_worked, 26), 26);
  f := d / 26;
  pct := coalesce(new.seniority_pct, 0);

  if new.net_target is not null and new.net_target > 0 then
    smig := coalesce((select smig_monthly from public.company_settings limit 1), 3266.10);
    extra := coalesce(new.bonus, 0) + coalesce(new.overtime, 0);   -- primes : en plus du net voulu
    target := round(new.net_target * f, 2) + extra;
    v_base := round(smig * f, 2);
    n0 := (public.payroll_calc(v_base * (1 + pct / 100) + extra, new.dependents, new.cnss_on) ->> 'net')::numeric;
    tr := 0; pa := 0;
    if target <= n0 then
      g := public.payroll_gross_from_net(target, new.dependents, new.cnss_on);
      v_base := round(greatest(g - extra, 0) / (1 + pct / 100), 2);
    else
      gap := target - n0;
      tr := least(round(500 * f, 2), gap);
      pa := least(round(smig / 191 * 2 * d, 2), gap - tr);
      if gap - tr - pa > 0.005 then
        g := public.payroll_gross_from_net(target - tr - pa, new.dependents, new.cnss_on);
        v_base := round(greatest(g - extra, 0) / (1 + pct / 100), 2);
      end if;
    end if;
    -- Ajuster au centime près avec le panier (puis le transport)
    for i in 1..3 loop
      res := target - (public.payroll_calc(v_base + round(v_base * pct / 100, 2) + extra, new.dependents, new.cnss_on, tr + pa) ->> 'net')::numeric;
      exit when res = 0;
      if pa + res >= 0 then pa := pa + res; else tr := greatest(tr + pa + res, 0); pa := 0; end if;
    end loop;
    new.transport := round(tr, 2);
    new.panier := round(pa, 2);
    new.base_gross := case when f > 0 then round(v_base / f, 2) else v_base end;
  else
    v_base := round(new.base_gross * f, 2);
  end if;

  new.seniority := round(v_base * pct / 100, 2);
  new.non_taxable := coalesce(new.transport, 0) + coalesce(new.panier, 0);
  v_calc := public.payroll_calc(v_base + new.seniority + new.bonus + new.overtime, new.dependents, new.cnss_on, new.non_taxable, new.deductions);
  v_net := (v_calc ->> 'net')::numeric;
  v_paid := ceil(v_net);
  new.calc := v_calc || jsonb_build_object('base_paid', v_base, 'arrondi', round(v_paid - v_net, 2), 'net_paid', v_paid,
    'charges_salariales', (v_calc ->> 'cnss')::numeric + (v_calc ->> 'amo')::numeric,
    'total_brut', (v_calc ->> 'gross')::numeric + new.non_taxable);
  new.updated_at := now();
  if new.status = 'brouillon' then
    select * into p from public.employee_private where employee_id = new.employee_id;
    new.info := jsonb_build_object('first_name', e.first_name, 'last_name', e.last_name, 'job_title', e.job_title,
      'hire_date', e.hire_date, 'cin', p.cin, 'cnss_number', p.cnss_number, 'rib', p.bank_rib, 'contract', p.contract_type,
      'address', p.address, 'matricule', lpad((select count(*) from public.employees x where x.created_at <= e.created_at)::text, 3, '0'));
  end if;
  return new;
end $$;

-- Les nouveaux bulletins prennent le net voulu de l'employé
create or replace function public.payslips_prepare_for(p_period date, p_employee uuid)
returns int language plpgsql security definer set search_path = public as $$
declare v_period date := date_trunc('month', p_period)::date; n int;
begin
  if public.current_employee_id() is not null and not public.has_perm('finance.view') then raise exception 'Réservé à la propriétaire'; end if;
  insert into public.payslips (employee_id, period, base_gross, transport, panier, dependents, cnss_on, days_worked, net_target)
  select ep.employee_id, v_period, ep.base_gross, ep.transport, ep.panier, ep.dependents, ep.cnss,
         public.payroll_days_in_month(e.hire_date, v_period), ep.net_target
  from public.employee_payroll ep join public.employees e on e.id = ep.employee_id
  where e.status = 'actif' and (ep.base_gross > 0 or ep.net_target > 0)
    and (p_employee is null or e.id = p_employee)
    and (e.hire_date is null or e.hire_date <= (v_period + interval '1 month - 1 day')::date)
  on conflict (employee_id, period) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- Refaire tous les bulletins déjà préparés avec le net voulu de chacun (et les jours selon la date d'entrée)
update public.payslips s set
  net_target = ep.net_target,
  days_worked = case when s.status = 'brouillon' then public.payroll_days_in_month(e.hire_date, s.period) else s.days_worked end
from public.employee_payroll ep, public.employees e
where ep.employee_id = s.employee_id and e.id = s.employee_id and ep.net_target is not null;

-- ==================== 20261204000055_paie_novembre_complet.sql ====================
-- Novembre 2026 : la propriétaire veut le net complet (sans prorata) pour les employés entrés le 10 novembre.
update public.payslips s set days_worked = 26
from public.employees e
where e.id = s.employee_id and s.period = '2026-11-01' and e.hire_date = '2026-11-10' and s.days_worked < 26;

-- ==================== 20261204000056_bulletins_visibles.sql ====================
-- Bulletins visibles par l'employé : réglage par employé (4 déc).
-- Pour l'instant : seulement Siham, Douae et Khaoula. La propriétaire change ça dans Paie > Salaires.
alter table public.employee_payroll add column if not exists show_slips boolean not null default false;

update public.employee_payroll ep set show_slips = true
from public.employees e
where e.id = ep.employee_id and e.first_name ~* '^(siham|douae?|doua|khaoula|khawla)';

drop policy if exists payslips_self on public.payslips;
create policy payslips_self on public.payslips for select to authenticated
  using (status = 'publie' and employee_id = public.current_employee_id()
         and exists (select 1 from public.employee_payroll ep where ep.employee_id = payslips.employee_id and ep.show_slips));

-- Publier ne prévient que ceux qui peuvent voir leur bulletin
create or replace function public.payslips_publish(p_ids uuid[])
returns int language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  if not public.has_perm('finance.view') then raise exception 'Réservé à la propriétaire'; end if;
  for r in update public.payslips set status = 'publie', published_at = now()
           where id = any(p_ids) and status = 'brouillon' returning id, employee_id, period loop
    if exists (select 1 from public.employee_payroll ep where ep.employee_id = r.employee_id and ep.show_slips) then
      perform public.notify(r.employee_id, 'bulletin_paie', 'Votre bulletin de paie est prêt',
        to_char(r.period, 'MM/YYYY'), '/paie/' || r.id, 'bulletin:' || r.id);
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

-- Retirer les notifications déjà envoyées à ceux qui ne doivent pas voir
delete from public.notifications nt
using public.employee_payroll ep
where nt.kind = 'bulletin_paie' and nt.recipient_id = ep.employee_id and not ep.show_slips;

-- ==================== 20261204000057_vehicules.sql ====================
-- =====================================================================
-- BOHEMIA OS : Véhicules (4 déc, demandé par la propriétaire)
-- - fiche véhicule : immatriculation, chauffeur, kilométrage, échéances
--   (assurance, visite technique, vidange) avec rappels
-- - documents scannés (carte grise, assurance, autorisations…) : stockage « vehicle-docs »
-- - historique : réparations, vidanges, visites, gasoil (recharges carte Afriquia) avec facture
-- - les MONTANTS sont dans une table à part, visible par la propriétaire seule
-- Rejouable.
-- =====================================================================
insert into public.permissions (key, label, module, sort_order)
values ('vehicles.manage', 'Gérer les véhicules (documents, entretien, gasoil)', 'Véhicules', 10)
on conflict (key) do nothing;
insert into public.employee_permissions (employee_id, permission, granted)
select id, 'vehicles.manage', true from public.employees where status = 'actif' and first_name ilike 'ayoub%'
on conflict (employee_id, permission) do nothing;

create table if not exists public.vehicles (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),     -- ex. Renault Master
  plate text,
  year int,
  km int,
  driver_id uuid references public.employees (id) on delete set null,
  insurance_until date,
  tech_visit_last date,
  tech_visit_next date,
  oil_last date,
  oil_last_km int,
  oil_next date,
  oil_next_km int,
  notes text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.vehicles enable row level security;
drop policy if exists vehicles_read on public.vehicles;
create policy vehicles_read on public.vehicles for select to authenticated using (true);
drop policy if exists vehicles_write on public.vehicles;
create policy vehicles_write on public.vehicles for all to authenticated
  using (public.has_perm('vehicles.manage') or public.has_perm('finance.view'))
  with check (public.has_perm('vehicles.manage') or public.has_perm('finance.view'));
drop trigger if exists t_touch on public.vehicles;
create trigger t_touch before update on public.vehicles for each row execute function public.touch_updated_at();
drop trigger if exists t_audit on public.vehicles;
create trigger t_audit after insert or update or delete on public.vehicles for each row execute function public.audit_trigger();

create table if not exists public.vehicle_logs (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicles (id) on delete cascade,
  kind text not null check (kind in ('gasoil', 'vidange', 'visite', 'reparation', 'assurance', 'autre')),
  log_date date not null default (now() at time zone 'Africa/Casablanca')::date,
  km int,
  liters numeric(8,2),
  description text,
  file_path text,                                   -- facture / ticket (photo ou PDF)
  created_by uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now()
);
create index if not exists vehicle_logs_idx on public.vehicle_logs (vehicle_id, log_date desc);
alter table public.vehicle_logs enable row level security;
drop policy if exists vehicle_logs_rw on public.vehicle_logs;
create policy vehicle_logs_rw on public.vehicle_logs for all to authenticated
  using (public.has_perm('vehicles.manage') or public.has_perm('finance.view'))
  with check (public.has_perm('vehicles.manage') or public.has_perm('finance.view'));
drop trigger if exists t_audit on public.vehicle_logs;
create trigger t_audit after insert or update or delete on public.vehicle_logs for each row execute function public.audit_trigger();

-- Montants : propriétaire seule
create table if not exists public.vehicle_log_amounts (
  log_id uuid primary key references public.vehicle_logs (id) on delete cascade,
  amount_mad numeric(12,2) not null check (amount_mad >= 0)
);
alter table public.vehicle_log_amounts enable row level security;
drop policy if exists vehicle_log_amounts_owner on public.vehicle_log_amounts;
create policy vehicle_log_amounts_owner on public.vehicle_log_amounts for all to authenticated
  using (public.has_perm('finance.view')) with check (public.has_perm('finance.view'));

-- Une vidange / visite / assurance enregistrée met à jour les échéances du véhicule
create or replace function public.vehicle_log_after()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.km is not null then
    update public.vehicles set km = greatest(coalesce(km, 0), new.km) where id = new.vehicle_id;
  end if;
  if new.kind = 'vidange' then
    update public.vehicles set oil_last = new.log_date, oil_last_km = coalesce(new.km, oil_last_km),
      oil_next = (new.log_date + interval '6 months')::date,
      oil_next_km = case when new.km is not null then new.km + 10000 else oil_next_km end
    where id = new.vehicle_id and (oil_last is null or oil_last <= new.log_date);
  elsif new.kind = 'visite' then
    update public.vehicles set tech_visit_last = new.log_date, tech_visit_next = (new.log_date + interval '1 year')::date
    where id = new.vehicle_id and (tech_visit_last is null or tech_visit_last <= new.log_date);
  end if;
  return new;
end $$;
drop trigger if exists t_after on public.vehicle_logs;
create trigger t_after after insert on public.vehicle_logs for each row execute function public.vehicle_log_after();

-- Rappels (chaque matin) : assurance, visite technique, vidange dans 15 jours ou dépassées
create or replace function public.vehicle_alerts()
returns int language plpgsql security definer set search_path = public as $$
declare v record; t date := (now() at time zone 'Africa/Casablanca')::date; w record; n int := 0; v_to uuid;
begin
  for v in select * from public.vehicles where is_active loop
    for w in select * from (values
        ('Assurance', v.insurance_until), ('Visite technique', v.tech_visit_next), ('Vidange', v.oil_next)) x(label, due)
      where due is not null and due <= t + 15 loop
      for v_to in select employee_id from public.finance_owner
                  union select ep.employee_id from public.employee_permissions ep join public.employees e on e.id = ep.employee_id
                        where ep.permission = 'vehicles.manage' and ep.granted and e.status = 'actif'
                  union select v.driver_id where v.driver_id is not null loop
        perform public.notify(v_to, 'vehicule', w.label || ' : ' || v.name || coalesce(' (' || v.plate || ')', ''),
          case when w.due < t then 'Dépassée depuis le ' || to_char(w.due, 'DD/MM/YYYY') || ' !' else 'À faire avant le ' || to_char(w.due, 'DD/MM/YYYY') || '.' end,
          '/vehicules/' || v.id, 'vehicule:' || v.id || ':' || w.label || ':' || w.due);
      end loop;
      n := n + 1;
    end loop;
    if v.oil_next_km is not null and v.km is not null and v.km >= v.oil_next_km - 500 then
      for v_to in select employee_id from public.finance_owner union select v.driver_id where v.driver_id is not null loop
        perform public.notify(v_to, 'vehicule', 'Vidange : ' || v.name, 'Kilométrage ' || v.km || ' km, vidange prévue à ' || v.oil_next_km || ' km.',
          '/vehicules/' || v.id, 'vehicule-km:' || v.id || ':' || v.oil_next_km);
      end loop;
    end if;
  end loop;
  return n;
end $$;
revoke execute on function public.vehicle_alerts() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('bohemia-vehicules') where exists (select 1 from cron.job where jobname = 'bohemia-vehicules');
    perform cron.schedule('bohemia-vehicules', '0 7 * * *', 'select public.vehicle_alerts()');
  end if;
end $$;

-- ==================== 20261204000058_vehicules_trajets.sql ====================
-- Véhicules : prise et dépôt (4 déc). Le chauffeur note l'heure (automatique), le kilométrage (photo du compteur),
-- le carburant, des photos de l'état ; au dépôt : photo de l'endroit et position GPS.
-- Alertes propriétaire : véhicule pas déposé à 19 h, kilométrage incohérent, problème signalé.
create table if not exists public.vehicle_trips (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicles (id) on delete cascade,
  employee_id uuid not null references public.employees (id) on delete cascade default public.current_employee_id(),
  out_at timestamptz not null default now(),
  out_km int,
  out_fuel text,
  out_photos text[] not null default '{}',
  out_note text,
  in_at timestamptz,
  in_km int,
  in_fuel text,
  in_photos text[] not null default '{}',
  in_lat numeric(9,6),
  in_lng numeric(9,6),
  in_note text,
  problem text,
  km_gap int,                       -- écart avec le dépôt précédent (km non déclarés)
  created_at timestamptz not null default now(),
  constraint trip_km_ok check (in_km is null or out_km is null or in_km >= out_km)
);
create index if not exists vehicle_trips_idx on public.vehicle_trips (vehicle_id, out_at desc);
create index if not exists vehicle_trips_emp_idx on public.vehicle_trips (employee_id, out_at desc);
create unique index if not exists vehicle_trips_one_open on public.vehicle_trips (vehicle_id) where in_at is null;
alter table public.vehicle_trips enable row level security;
drop policy if exists trips_read on public.vehicle_trips;
create policy trips_read on public.vehicle_trips for select to authenticated
  using (employee_id = public.current_employee_id() or public.has_perm('vehicles.manage') or public.has_perm('finance.view'));
drop policy if exists trips_insert on public.vehicle_trips;
create policy trips_insert on public.vehicle_trips for insert to authenticated
  with check (employee_id = public.current_employee_id());
drop policy if exists trips_update on public.vehicle_trips;
create policy trips_update on public.vehicle_trips for update to authenticated
  using (employee_id = public.current_employee_id() or public.has_perm('vehicles.manage'))
  with check (employee_id = public.current_employee_id() or public.has_perm('vehicles.manage'));
drop trigger if exists t_audit on public.vehicle_trips;
create trigger t_audit after insert or update or delete on public.vehicle_trips for each row execute function public.audit_trigger();

create or replace function public.vehicle_trip_alert(p_trip uuid, p_title text, p_body text, p_key text)
returns void language plpgsql security definer set search_path = public as $$
declare o uuid;
begin
  for o in select employee_id from public.finance_owner
           union select ep.employee_id from public.employee_permissions ep join public.employees e on e.id = ep.employee_id
                 where ep.permission = 'vehicles.manage' and ep.granted and e.status = 'actif' loop
    perform public.notify(o, 'vehicule_trajet', p_title, p_body, '/vehicules/' || (select vehicle_id from public.vehicle_trips where id = p_trip) || '#trajets', p_key);
  end loop;
end $$;

create or replace function public.vehicle_trip_after()
returns trigger language plpgsql security definer set search_path = public as $$
declare v public.vehicles; who text; prev int;
begin
  select * into v from public.vehicles where id = new.vehicle_id;
  select first_name into who from public.employees where id = new.employee_id;
  if tg_op = 'INSERT' then
    select in_km into prev from public.vehicle_trips where vehicle_id = new.vehicle_id and in_km is not null and id <> new.id order by in_at desc limit 1;
    prev := coalesce(prev, v.km);
    if new.out_km is not null and prev is not null and abs(new.out_km - prev) > 20 then
      update public.vehicle_trips set km_gap = new.out_km - prev where id = new.id;
      perform public.vehicle_trip_alert(new.id, 'Kilométrage incohérent : ' || v.name,
        who || ' a pris le véhicule à ' || new.out_km || ' km, mais il avait été déposé à ' || prev || ' km (écart ' || (new.out_km - prev) || ' km).', 'trip-km:' || new.id);
    end if;
    if new.out_km is not null then update public.vehicles set km = greatest(coalesce(km, 0), new.out_km) where id = new.vehicle_id; end if;
  end if;
  if new.in_km is not null and (tg_op = 'INSERT' or old.in_km is distinct from new.in_km) then
    update public.vehicles set km = greatest(coalesce(km, 0), new.in_km) where id = new.vehicle_id;
  end if;
  if new.problem is not null and length(trim(new.problem)) > 0 and (tg_op = 'INSERT' or old.problem is distinct from new.problem) then
    perform public.vehicle_trip_alert(new.id, 'Problème signalé : ' || v.name, who || ' : ' || left(new.problem, 200), 'trip-pb:' || new.id || ':' || md5(new.problem));
  end if;
  return new;
end $$;
drop trigger if exists t_after on public.vehicle_trips;
create trigger t_after after insert or update on public.vehicle_trips for each row execute function public.vehicle_trip_after();

-- 19 h : véhicule pas encore déposé
create or replace function public.vehicle_trips_evening()
returns int language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in select t.*, v.name as vname, e.first_name from public.vehicle_trips t join public.vehicles v on v.id = t.vehicle_id join public.employees e on e.id = t.employee_id
           where t.in_at is null loop
    perform public.vehicle_trip_alert(r.id, 'Pas encore déposé : ' || r.vname,
      r.first_name || ' l''a pris à ' || to_char(r.out_at at time zone 'Africa/Casablanca', 'HH24:MI') || ' le ' || to_char(r.out_at at time zone 'Africa/Casablanca', 'DD/MM') || '.',
      'trip-soir:' || r.id || ':' || to_char(now() at time zone 'Africa/Casablanca', 'YYYY-MM-DD'));
    perform public.notify(r.employee_id, 'vehicule_trajet', 'Pensez à déposer le véhicule', r.vname || ' : touchez « Je dépose » avec la photo.', '/vehicule', 'trip-soir-moi:' || r.id || ':' || to_char(now() at time zone 'Africa/Casablanca', 'YYYY-MM-DD'));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.vehicle_trips_evening() from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('bohemia-vehicules-soir') where exists (select 1 from cron.job where jobname = 'bohemia-vehicules-soir');
    perform cron.schedule('bohemia-vehicules-soir', '0 18 * * *', 'select public.vehicle_trips_evening()');  -- 18 h UTC = 19 h Casablanca
  end if;
end $$;

-- ==================== 20261204000059_vehicules_sans_19h.sql ====================
-- Pas d'horaire fixe : on retire l'alerte « pas déposé à 19 h ».
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('bohemia-vehicules-soir') where exists (select 1 from cron.job where jobname = 'bohemia-vehicules-soir');
  end if;
end $$;
drop function if exists public.vehicle_trips_evening();

-- ==================== 20261205000060_pointage_wifi_un_poste.sql ====================
-- Pointage : wifi du bureau obligatoire, un ordinateur = une seule personne.
alter table public.company_settings add column if not exists office_ips text[] not null default '{}';
alter table public.kiosk_devices add column if not exists employee_id uuid references public.employees (id) on delete set null;
create unique index if not exists kiosk_devices_one_per_employee on public.kiosk_devices (employee_id) where employee_id is not null and is_active;

create or replace function public.kiosk_punch(p_token text, p_employee uuid, p_pin text, p_kind public.punch_kind, p_ip text default null,
  p_motif text default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_kiosk public.kiosk_devices;
  v_pin public.employee_pins;
  v_last public.punch_kind;
  v_today date := public.local_today();
  v_now timestamptz := now();
  v_day public.attendance_days;
  v_emp public.employees;
  v_local time := (now() at time zone 'Africa/Casablanca')::time;
  v_ws public.work_schedules;
  v_ips text[];
begin
  select * into v_kiosk from public.kiosk_devices
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and is_active;
  if v_kiosk.id is null then
    return jsonb_build_object('ok', false, 'error', 'Ce poste n''est pas autorisé pour le pointage.');
  end if;
  if v_kiosk.allowed_ip is not null and coalesce(p_ip, '') <> v_kiosk.allowed_ip then
    return jsonb_build_object('ok', false, 'error', 'Pointage refusé : réseau non autorisé.');
  end if;
  -- Wifi du bureau obligatoire
  select office_ips into v_ips from public.company_settings limit 1;
  if coalesce(array_length(v_ips, 1), 0) > 0 and not (coalesce(p_ip, '') = any (v_ips)) then
    return jsonb_build_object('ok', false, 'error', 'Pointage refusé : connectez-vous au wifi du bureau.');
  end if;
  -- Un ordinateur = une seule personne
  if v_kiosk.employee_id is not null and v_kiosk.employee_id <> p_employee then
    return jsonb_build_object('ok', false, 'error', 'Cet ordinateur est celui de ' ||
      coalesce((select first_name from public.employees where id = v_kiosk.employee_id), 'un collègue') || '. Pointez sur votre ordinateur.');
  end if;
  if exists (select 1 from public.kiosk_devices k where k.employee_id = p_employee and k.is_active and k.id <> v_kiosk.id) then
    return jsonb_build_object('ok', false, 'error', 'Pointez depuis votre ordinateur habituel.');
  end if;

  select * into v_emp from public.employees where id = p_employee and status = 'actif';
  if v_emp.id is null then
    return jsonb_build_object('ok', false, 'error', 'Employé introuvable ou inactif.');
  end if;

  select * into v_pin from public.employee_pins where employee_id = p_employee for update;
  if v_pin.employee_id is null then
    return jsonb_build_object('ok', false, 'error', 'Aucun code PIN défini. Contactez la direction.');
  end if;
  if v_pin.locked_until is not null and v_pin.locked_until > v_now then
    return jsonb_build_object('ok', false, 'error', 'Trop de tentatives. Réessayez dans quelques minutes.');
  end if;
  if extensions.crypt(p_pin, v_pin.pin_hash) <> v_pin.pin_hash then
    update public.employee_pins set
      failed_attempts = failed_attempts + 1,
      locked_until = case when failed_attempts + 1 >= 5 then v_now + interval '5 minutes' else null end
    where employee_id = p_employee;
    return jsonb_build_object('ok', false, 'error', 'Code PIN incorrect.');
  end if;
  update public.employee_pins set failed_attempts = 0, locked_until = null where employee_id = p_employee;
  if v_kiosk.employee_id is null then
    update public.kiosk_devices set employee_id = p_employee where id = v_kiosk.id;
  end if;

  select kind into v_last from public.time_punches
  where employee_id = p_employee and work_date = v_today and not voided
  order by punched_at desc limit 1;

  if p_kind = 'arrivee' and v_last is not null then
    return jsonb_build_object('ok', false, 'error', 'Arrivée déjà enregistrée aujourd''hui.');
  elsif p_kind = 'sortie' and (v_last is null or v_last not in ('arrivee', 'retour')) then
    return jsonb_build_object('ok', false, 'error', 'Vous devez être présent pour déclarer une sortie.');
  elsif p_kind = 'retour' and (v_last is distinct from 'sortie') then
    return jsonb_build_object('ok', false, 'error', 'Aucune sortie en cours.');
  elsif p_kind = 'depart' and (v_last is null or v_last not in ('arrivee', 'retour')) then
    return jsonb_build_object('ok', false, 'error', case when v_last = 'depart' then 'Départ déjà enregistré.' when v_last = 'sortie' then 'Pointez votre retour avant le départ.' else 'Aucune arrivée enregistrée aujourd''hui.' end);
  end if;

  -- Sortie : motif obligatoire ; la pause (1 h) se prend seulement dans la plage autorisée (ni en début ni en fin de journée)
  if p_kind = 'sortie' then
    if p_motif is null or p_motif not in ('pause', 'achat', 'deplacement', 'visite_client', 'autre') then
      return jsonb_build_object('ok', false, 'error', 'Choisissez le motif de la sortie.');
    end if;
    if p_motif = 'pause' then
      select * into v_ws from public.work_schedules where is_default limit 1;
      if v_local < coalesce(v_ws.break_from, '11:00'::time) or v_local > coalesce(v_ws.break_to, '15:00'::time) then
        return jsonb_build_object('ok', false, 'error', format('La pause se prend entre %s et %s.',
          to_char(coalesce(v_ws.break_from, '11:00'::time), 'HH24"h"MI'), to_char(coalesce(v_ws.break_to, '15:00'::time), 'HH24"h"MI')));
      end if;
      if exists (select 1 from public.time_punches where employee_id = p_employee and work_date = v_today and not voided and kind = 'sortie' and motif = 'pause') then
        return jsonb_build_object('ok', false, 'error', 'Pause déjà prise aujourd''hui.');
      end if;
    end if;
  end if;

  insert into public.time_punches (employee_id, work_date, kind, punched_at, source, kiosk_id, motif, note)
  values (p_employee, v_today, p_kind, v_now, 'kiosque', v_kiosk.id,
    case when p_kind = 'sortie' then p_motif end, case when p_kind = 'sortie' then nullif(trim(left(p_note, 200)), '') end);

  perform public.recompute_attendance_day(p_employee, v_today);
  select * into v_day from public.attendance_days where employee_id = p_employee and work_date = v_today;

  return jsonb_build_object(
    'ok', true,
    'employee', trim(v_emp.first_name || ' ' || v_emp.last_name),
    'kind', p_kind,
    'at', v_now,
    'status', v_day.status,
    'late_minutes', v_day.late_minutes,
    'worked_minutes', v_day.worked_minutes,
    'overtime_minutes', v_day.overtime_minutes
  );
end $$;
revoke execute on function public.kiosk_punch(text, uuid, text, public.punch_kind, text, text, text) from public, anon, authenticated;
grant execute on function public.kiosk_punch(text, uuid, text, public.punch_kind, text, text, text) to service_role;

-- Kiosque lié à une personne : n'afficher qu'elle
create or replace function public.kiosk_employees(p_token text)
returns table (id uuid, first_name text, last_name text, photo_path text, department text, last_kind public.punch_kind, has_pin boolean)
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_kiosk public.kiosk_devices;
begin
  select * into v_kiosk from public.kiosk_devices k
  where k.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and k.is_active;
  if v_kiosk.id is null then raise exception 'KIOSQUE_NON_AUTORISE'; end if;
  update public.kiosk_devices set last_seen_at = now() where kiosk_devices.id = v_kiosk.id;
  return query
    select e.id, e.first_name, e.last_name, e.photo_path, d.name,
      (select tp.kind from public.time_punches tp
        where tp.employee_id = e.id and tp.work_date = public.local_today() and not tp.voided
        order by tp.punched_at desc limit 1),
      exists (select 1 from public.employee_pins ep where ep.employee_id = e.id)
    from public.employees e
    left join public.departments d on d.id = e.department_id
    where e.status = 'actif'
      and (v_kiosk.employee_id is null or e.id = v_kiosk.employee_id)
      and (v_kiosk.employee_id is not null or not exists (select 1 from public.kiosk_devices k2 where k2.employee_id = e.id and k2.is_active))
    order by e.first_name, e.last_name;
end $$;
revoke execute on function public.kiosk_employees(text) from public, anon, authenticated;
grant execute on function public.kiosk_employees(text) to service_role;

-- ==================== 20261205000061_installation_photos.sql ====================
-- Installation : « C'est installé » + toutes les photos de l'installation
alter table public.events
  add column if not exists installed_at timestamptz,
  add column if not exists installed_by uuid references public.employees (id) on delete set null;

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
  else
    raise exception 'Action invalide';
  end if;
end $$;

-- Retirer une photo envoyée par erreur : son auteur ou la gestion des événements
drop policy if exists fdocs_delete on public.field_docs;
create policy fdocs_delete on public.field_docs for delete to authenticated
  using (kind = 'photo_installation' and (created_by = public.current_employee_id() or public.has_perm('events.manage')));

-- ==================== 20261205000062_conges_heures_justificatif.sql ====================
-- Demandes : sortie / demi-journée / congé avec heures (de … à …) et justificatif
alter table public.leave_requests
  add column if not exists start_time time,
  add column if not exists end_time time,
  add column if not exists attachment_path text;
alter table public.leave_requests drop constraint if exists leave_requests_times_chk;
alter table public.leave_requests add constraint leave_requests_times_chk
  check ((start_time is null and end_time is null) or (start_time is not null and end_time is not null and end_time > start_time));

insert into storage.buckets (id, name, public, file_size_limit) values ('leave-docs', 'leave-docs', false, 10485760)
on conflict (id) do nothing;

create or replace function public.leave_after_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_to uuid;
  v_name text;
  v_when text;
begin
  select trim(first_name || ' ' || last_name) into v_name from public.employees where id = new.employee_id;
  v_when := case when new.start_date = new.end_date then to_char(new.start_date, 'DD/MM/YYYY')
    else to_char(new.start_date, 'DD/MM') || ' → ' || to_char(new.end_date, 'DD/MM/YYYY') end
    || case when new.start_time is not null then ' · ' || to_char(new.start_time, 'HH24"h"MI') || ' → ' || to_char(new.end_time, 'HH24"h"MI') else ' · journée' end
    || case when new.attachment_path is not null then ' · 📎' else '' end;
  if tg_op = 'INSERT' and new.status = 'en_attente' then
    for v_to in
      select e.id from public.employees e where e.status = 'actif' and (e.role = 'admin'
        or exists (select 1 from public.employee_permissions ep where ep.employee_id = e.id and ep.permission = 'leaves.manage' and ep.granted))
      union
      select dm.employee_id from public.department_managers dm join public.employees x on x.id = new.employee_id where dm.department_id = x.department_id
    loop
      perform public.notify(v_to, 'conge_en_attente', 'Demande : ' || v_name, v_when, '/conges?vue=validation');
    end loop;
  elsif tg_op = 'UPDATE' and new.status is distinct from old.status and new.status in ('validee', 'refusee') then
    perform public.notify(new.employee_id, 'conge_' || new.status,
      'Votre demande du ' || to_char(new.start_date, 'DD/MM') || ' a été ' || case when new.status = 'validee' then 'validée' else 'refusée' end,
      new.review_comment, '/conges');
  end if;
  return new;
end $$;

-- ==================== 20261206000063_vente_total_anniversaire.sql ====================
-- Vente d'un anniversaire à partir du total du devis (hors formule) :
-- activités choisies comptées au prix catalogue, le reste en « Setup / décoration », avance enregistrée.
-- Saisie : page /ventes-anniversaires (propriétaire).
create or replace function public.record_birthday_sale(p_event uuid, p_total numeric, p_advance numeric default 0)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_n int := 1;
  v_ev public.events;
  v_q uuid;
  v_act numeric := 0;
  v_rest numeric;
  v_i int := 0;
  r record;
begin
  if p_total is null or p_total <= 0 then return 'total_invalide'; end if;
  if not public.has_perm('finance.view') then raise exception 'Permission refusée'; end if;
  select * into v_ev from public.events where id = p_event;
  if v_ev.id is null then return 'introuvable'; end if;

  -- Un autre devis accepté existe déjà : on ne double pas la vente
  if exists (select 1 from public.quotes where event_id = v_ev.id and status = 'accepte' and title <> 'Total anniversaire') then
    if exists (select 1 from public.quotes where event_id = v_ev.id and status = 'accepte' and total_mad = p_total) then
      v_q := null; -- même total déjà là
    else
      return 'autre_devis_accepte';
    end if;
  else
    update public.quotes set status = 'annule' where event_id = v_ev.id and title = 'Total anniversaire' and status <> 'annule';
    insert into public.quotes (event_id, client_id, title, status, vat_rate, deposit_pct, decided_at, intro, created_by)
    values (v_ev.id, v_ev.client_id, 'Total anniversaire', 'accepte', 0,
      least(100, greatest(0, round(coalesce(p_advance, 0) * 100 / p_total, 2))), now(),
      'Total du devis donné par la direction (hors formule).', null)
    returning id into v_q;
    for r in
      select a.name, a.emoji, a.category, ea.qty,
        case when a.flat then coalesce(a.price, 0)
             when a.category = 'atelier' then coalesce(a.price, 0) * ea.qty
             when a.category = 'stand' then coalesce(a.price, 0) + greatest(0, ea.qty - 20) * a.per_person
             else coalesce(a.price, 0) end as amount
      from public.event_activities ea join public.activity_catalog a on a.code = ea.code
      where ea.event_id = v_ev.id order by a.sort_order
    loop
      if r.amount > 0 then
        v_i := v_i + 1;
        insert into public.quote_lines (quote_id, section, label, qty, unit_price, sort_order)
        values (v_q, 'Activités', trim(coalesce(r.emoji || ' ', '') || r.name)
          || case when r.category in ('stand', 'atelier') then ' (' || r.qty || ' pers.)' else '' end, 1, r.amount, v_i);
        v_act := v_act + r.amount;
      end if;
    end loop;
    v_rest := p_total - v_act;
    if v_rest > 0 then
      insert into public.quote_lines (quote_id, section, label, qty, unit_price, sort_order)
      values (v_q, 'Setup / décoration', 'Setup, décoration et installation', 1, v_rest, 0);
    elsif v_rest < 0 then
      -- activités plus chères que le total : on garde le total donné (remise)
      update public.quotes set discount_mad = -v_rest where id = v_q;
    end if;
    perform public.quote_recompute(v_q);
  end if;

  if coalesce(p_advance, 0) > 0 then
    delete from public.payments where event_id = v_ev.id and invoice_id is null and note = 'Avance (total anniversaire)';
    insert into public.payments (event_id, amount_mad, method, note, created_by)
    values (v_ev.id, p_advance, 'À préciser', 'Avance (total anniversaire)', null);
  end if;
  return case when v_n > 1 then 'ok_plusieurs' when v_q is null then 'ok_deja' when v_rest < 0 then 'ok_remise' else 'ok' end;
end $$;
revoke execute on function public.record_birthday_sale(uuid, numeric, numeric) from public, anon;
grant execute on function public.record_birthday_sale(uuid, numeric, numeric) to authenticated;

-- ==================== 20261206000064_vente_anniv_direction.sql ====================
-- record_birthday_sale : utilisable aussi par la direction depuis la console (pas d'utilisateur connecté).
do $$
declare v text;
begin
  v := pg_get_functiondef('public.record_birthday_sale(uuid, numeric, numeric)'::regprocedure);
  v := replace(v, 'if not public.has_perm(''finance.view'') then', 'if auth.uid() is not null and not public.has_perm(''finance.view'') then');
  execute v;
end $$;

-- ==================== 20261206000065_vases_contenants.sql ====================
-- Vases & contenants : 1 article par modèle (photo seule + photo du lot en carrousel).
-- Quantité = nombre d'articles sur la photo du lot (vases roses : 10 modèles différents, 1 de chaque).
insert into public.stock_categories (name, icon, color, sort_order)
select 'Vases & contenants', 'vase', 'teal', 70 where not exists (select 1 from public.stock_categories where name = 'Vases & contenants');

insert into public.stock_items (code, name, category_id, color, material, qty_good, unit, photo_path, photo_paths)
select v.code, v.name, (select id from public.stock_categories c where c.name = 'Vases & contenants' limit 1),
       v.color, v.material, v.qty, 'pièce', v.photo_path, v.photo_paths::text[]
from (values
  ('VAS-01', 'Vase blanc à anneaux', 'Blanc', 'Céramique', 2, '/catalogue/vases/vas-01-1.jpg', '{/catalogue/vases/vas-01-2.jpg}'),
  ('BOU-01', 'Bougeoir verre lisse', 'Transparent', 'Verre', 2, '/catalogue/vases/bou-01-1.jpg', '{/catalogue/vases/bou-01-2.jpg}'),
  ('BOU-02', 'Bougeoir verre strié', 'Transparent', 'Verre', 3, '/catalogue/vases/bou-02-1.jpg', '{/catalogue/vases/bou-02-2.jpg}'),
  ('BOU-03', 'Bougeoir verre ciselé', 'Transparent', 'Verre', 3, '/catalogue/vases/bou-03-1.jpg', '{/catalogue/vases/bou-03-2.jpg}'),
  ('BOU-04', 'Bougeoir verre classique', 'Transparent', 'Verre', 3, '/catalogue/vases/bou-04-1.jpg', '{/catalogue/vases/bou-04-2.jpg}'),
  ('VAS-02', 'Vase tulipe verre', 'Transparent', 'Verre', 6, '/catalogue/vases/vas-02-1.jpg', '{/catalogue/vases/vas-02-2.jpg}'),
  ('VAS-03', 'Bouteille verte à motifs ronds', 'Vert', 'Verre', 3, '/catalogue/vases/vas-03-1.jpg', '{/catalogue/vases/vas-03-2.jpg}'),
  ('VAS-04', 'Bouteille verte losanges', 'Vert', 'Verre', 3, '/catalogue/vases/vas-04-1.jpg', '{/catalogue/vases/vas-04-2.jpg}'),
  ('VAS-05', 'Vase vert côtelé', 'Vert', 'Verre', 3, '/catalogue/vases/vas-05-1.jpg', '{/catalogue/vases/vas-05-2.jpg}'),
  ('POT-01', 'Pot beige à anses', 'Beige', 'Terre cuite', 8, '/catalogue/vases/pot-01-1.jpg', '{/catalogue/vases/pot-01-2.jpg}'),
  ('POT-02', 'Pot terracotta à anses', 'Terracotta', 'Terre cuite', 4, '/catalogue/vases/pot-02-1.jpg', '{/catalogue/vases/pot-02-2.jpg}'),
  ('VAS-06', 'Vase boule strié', 'Transparent', 'Verre', 15, '/catalogue/vases/vas-06-1.jpg', '{/catalogue/vases/vas-06-2.jpg}'),
  ('TAS-01', 'Tasse verre à anse métal', 'Transparent', 'Verre', 9, '/catalogue/vases/tas-01-1.jpg', '{/catalogue/vases/tas-01-2.jpg}'),
  ('ROS-01', 'Vase rose bouteille striée haute', 'Rose', 'Verre', 1, '/catalogue/vases/ros-01-1.jpg', '{/catalogue/vases/ros-01-2.jpg}'),
  ('ROS-02', 'Vase rose losanges haut', 'Rose', 'Verre', 1, '/catalogue/vases/ros-02-1.jpg', '{/catalogue/vases/ros-02-2.jpg}'),
  ('ROS-03', 'Vase rose bouteille striée', 'Rose', 'Verre', 1, '/catalogue/vases/ros-03-1.jpg', '{/catalogue/vases/ros-03-2.jpg}'),
  ('ROS-04', 'Vase rose hexagonal', 'Rose', 'Verre', 1, '/catalogue/vases/ros-04-1.jpg', '{/catalogue/vases/ros-04-2.jpg}'),
  ('ROS-05', 'Vase rose petit strié', 'Rose', 'Verre', 1, '/catalogue/vases/ros-05-1.jpg', '{/catalogue/vases/ros-05-2.jpg}'),
  ('ROS-06', 'Vase rose goutte', 'Rose', 'Verre', 1, '/catalogue/vases/ros-06-1.jpg', '{/catalogue/vases/ros-06-2.jpg}'),
  ('ROS-07', 'Vase rose boule nid dabeille', 'Rose', 'Verre', 1, '/catalogue/vases/ros-07-1.jpg', '{/catalogue/vases/ros-07-2.jpg}'),
  ('VAS-07', 'Bouteille bleue', 'Bleu', 'Céramique', 6, '/catalogue/vases/vas-07-1.jpg', '{/catalogue/vases/vas-07-2.jpg}'),
  ('VAS-08', 'Vase strié haut', 'Transparent', 'Verre', 5, '/catalogue/vases/vas-08-1.jpg', '{/catalogue/vases/vas-08-2.jpg}'),
  ('VAS-09', 'Vase noir double boule', 'Noir', 'Céramique', 5, '/catalogue/vases/vas-09-1.jpg', '{/catalogue/vases/vas-09-2.jpg}'),
  ('BOL-01', 'Bol carré verre', 'Transparent', 'Verre', 6, '/catalogue/vases/bol-01-1.jpg', '{/catalogue/vases/bol-01-2.jpg}'),
  ('ROS-08', 'Vase rose boule à facettes', 'Rose', 'Verre', 1, '/catalogue/vases/ros-08-1.jpg', '{/catalogue/vases/ros-08-2.jpg}'),
  ('ROS-09', 'Vase rose petit losanges', 'Rose', 'Verre', 1, '/catalogue/vases/ros-09-1.jpg', '{/catalogue/vases/ros-09-2.jpg}'),
  ('ROS-10', 'Vase rose large strié', 'Rose', 'Verre', 1, '/catalogue/vases/ros-10-1.jpg', '{/catalogue/vases/ros-10-2.jpg}')
) as v(code, name, color, material, qty, photo_path, photo_paths)
where not exists (select 1 from public.stock_items s where upper(s.code) = upper(v.code));

-- ==================== 20261206000066_stands_prestataires.sql ====================
-- Qui fait chaque stand (6 déc) : Mouna = crêpes, gaufres, barbe à papa, pop-corn ;
-- Mehdi Shawarma = burger, chawarma, grillade, hot dog ; Mondolina = glace ; bonbons et le reste des stands = Bohemia.
alter table public.activity_catalog add column if not exists made_by text;
update public.activity_catalog set made_by = case
  when code in ('crepe', 'gaufre', 'barbe', 'popcorn') then 'Mouna'
  when code in ('burger', 'chawarma', 'grill', 'hotdog') then 'Mehdi'
  when code = 'glace' then 'Mondolina'
  when category in ('animation', 'gonflable') then 'Mouna'
  else 'Bohemia' end;

update public.formulas set made_by = case
  when code in ('bb-crepe', 'bb-gaufre', 'bb-barbe', 'bb-popcorn') then 'Mouna'
  when code in ('bb-burger', 'bb-chawarma', 'bb-grill', 'bb-hotdog') then 'Mehdi'
  when code = 'bb-glace' then 'Mondolina'
  else 'Bohemia' end,
  supplier_id = null
where category = 'Stands';
update public.formulas f set supplier_id = s.id
from public.suppliers s
where f.category = 'Stands' and f.made_by <> 'Bohemia' and s.is_active and s.name ilike f.made_by || '%';

-- ==================== 20261206000067_stand_hotdog.sql ====================
-- Stand hot dog (Mehdi Shawarma) : 3400 DH jusqu'à 20 personnes, puis 170 DH par personne (3400 / 20).
insert into public.activity_catalog (code, category, name, emoji, price, per_person, sort_order, made_by)
values ('hotdog', 'stand', 'Stand hot dog', '🌭', 3400, 170, 325, 'Mehdi')
on conflict (code) do update set price = 3400, per_person = 170, made_by = 'Mehdi';

insert into public.formulas (code, category, name, description, included, pricing, made_by, sort_order)
values ('bb-hotdog', 'Stands', 'Stand hot dog', 'Prix pour 20 personnes minimum, puis supplément par personne. 1 portion par personne.',
  '[]'::jsonb, '{"mode": "stand", "base": 3400, "min": 20, "per_pers": 170}'::jsonb, 'Mehdi', 134)
on conflict (code) do nothing;
update public.formulas f set supplier_id = s.id from public.suppliers s
where f.code = 'bb-hotdog' and f.supplier_id is null and s.is_active and s.name ilike 'Mehdi%';

-- ==================== 20261206000068_paniers_corbeilles.sql ====================
-- Paniers & corbeilles (inventaire du 6 déc) + vase torsadé. Photo seule + photo du lot en carrousel.
insert into public.stock_categories (name, icon, color, sort_order)
select 'Paniers & corbeilles', 'box', 'clay', 72 where not exists (select 1 from public.stock_categories where name = 'Paniers & corbeilles');
insert into public.stock_categories (name, icon, color, sort_order)
select 'Vases & contenants', 'vase', 'teal', 70 where not exists (select 1 from public.stock_categories where name = 'Vases & contenants');

insert into public.stock_items (code, name, category_id, color, material, qty_good, unit, photo_path, photo_paths, notes)
select v.code, v.name, (select id from public.stock_categories c where c.name = v.cat limit 1),
       v.color, v.material, v.qty, 'pièce', v.p1, v.p2::text[], nullif(v.note, '')
from (values
  ('PAN-01', 'Grand panier en osier à anse', 'Paniers & corbeilles', 'Naturel', 'Osier', 10, '/catalogue/paniers/pan-01-1.jpg', '{/catalogue/paniers/pan-01-2.jpg}', 'Bord large tressé, anse torsadée. Quantité à vérifier au dépôt.'),
  ('PAN-02', 'Petit panier en osier à anse', 'Paniers & corbeilles', 'Naturel', 'Osier', 1, '/catalogue/paniers/pan-02-1.jpg', '{}', 'Anse fine, tressage ajouré.'),
  ('PAN-03-G', 'Panier à ruban · grand', 'Paniers & corbeilles', 'Naturel, ruban bleu-gris', 'Paille', 1, '/catalogue/paniers/pan-03-g-1.jpg', '{/catalogue/paniers/pan-03-g-2.jpg}', ''),
  ('PAN-03-M', 'Panier à ruban · moyen', 'Paniers & corbeilles', 'Naturel, ruban bleu-gris', 'Paille', 1, '/catalogue/paniers/pan-03-m-1.jpg', '{/catalogue/paniers/pan-03-m-2.jpg,/catalogue/paniers/pan-03-m-3.jpg}', ''),
  ('PAN-03-P', 'Panier à ruban · petit', 'Paniers & corbeilles', 'Naturel, ruban bleu-gris', 'Paille', 1, '/catalogue/paniers/pan-03-p-1.jpg', '{/catalogue/paniers/pan-03-p-2.jpg}', ''),
  ('COR-01', 'Corbeille rectangulaire', 'Paniers & corbeilles', 'Naturel', 'Paille tressée', 4, '/catalogue/paniers/cor-01-1.jpg', '{/catalogue/paniers/cor-01-2.jpg}', ''),
  ('PAN-04', 'Panier ventru naturel', 'Paniers & corbeilles', 'Naturel', 'Jonc de mer', 3, '/catalogue/paniers/pan-04-1.jpg', '{/catalogue/paniers/pan-04-2.jpg}', ''),
  ('PAN-05', 'Panier ventru bicolore', 'Paniers & corbeilles', 'Brun foncé et paille', 'Jonc de mer', 1, '/catalogue/paniers/pan-05-1.jpg', '{}', 'Chevrons brun foncé.'),
  ('BAB-01', 'Panier brodé « it''s a Boy »', 'Paniers & corbeilles', 'Naturel, bleu ciel', 'Paille', 1, '/catalogue/paniers/bab-01-1.jpg', '{}', 'Baby shower garçon.'),
  ('BAB-02', 'Panier brodé « Baby Girl »', 'Paniers & corbeilles', 'Naturel, rose poudré', 'Paille', 1, '/catalogue/paniers/bab-02-1.jpg', '{}', 'Baby shower fille.'),
  ('NID-01', 'Nid décoratif en fibres', 'Paniers & corbeilles', 'Naturel', 'Fibre de coco', 13, '/catalogue/paniers/nid-01-1.jpg', '{/catalogue/paniers/nid-01-2.jpg}', ''),
  ('VAS-10', 'Vase torsadé col long', 'Vases & contenants', 'Transparent', 'Verre', 28, '/catalogue/paniers/vas-10-1.jpg', '{/catalogue/paniers/vas-10-2.jpg}', '')
) as v(code, name, cat, color, material, qty, p1, p2, note)
where not exists (select 1 from public.stock_items s where upper(s.code) = upper(v.code));

-- ==================== 20261206000069_chevalet_loge_miroir.sql ====================
-- 6 déc : grand chevalet (nouvelle photo sur l'article existant), barre lumineuse 5 boules, miroir carré blanc.
update public.stock_items set photo_paths = array_append(photo_paths, '/catalogue/materiel/dec-09-2.jpg')
where upper(code) = 'DEC-09' and not ('/catalogue/materiel/dec-09-2.jpg' = any (photo_paths));

insert into public.stock_items (code, name, category_id, color, material, qty_good, unit, photo_path, photo_paths, notes)
select v.code, v.name, (select id from public.stock_categories c where c.name = v.cat limit 1), v.color, v.material, 1, 'pièce', v.p1, '{}', 'Quantité à confirmer.'
from (values
  ('LUM-01', 'Barre lumineuse 5 boules (style loge)', 'Lumières', 'Chromé, boules blanches', 'Métal et verre', '/catalogue/materiel/lum-loge-1.jpg'),
  ('MIR-01', 'Miroir carré cadre blanc', 'Décoration', 'Blanc', 'Bois et miroir', '/catalogue/materiel/mir-carre-1.jpg')
) as v(code, name, cat, color, material, p1)
where not exists (select 1 from public.stock_items s where upper(s.code) = upper(v.code));

-- ==================== 20261206000070_chevalets_qte.sql ====================
-- Grand chevalet bois : 3 pièces (confirmé le 6 déc).
update public.stock_items set qty_good = 3 where upper(code) = 'DEC-09';

-- ==================== 20261206000071_barre_miroir_qte.sql ====================
-- Confirmé le 6 déc : 2 barres lumineuses, 1 miroir.
update public.stock_items set qty_good = 2, notes = null where upper(code) = 'LUM-01';
update public.stock_items set qty_good = 1, notes = null where upper(code) = 'MIR-01';

-- ==================== 20261206000072_caisse_bons.sql ====================
-- Caisse espèces : bon (photo ou PDF) joint à chaque ligne. Propriétaire seule.
alter table public.bank_lines add column if not exists attachment_path text;
insert into storage.buckets (id, name, public, file_size_limit) values ('cash-docs', 'cash-docs', false, 10485760)
on conflict (id) do nothing;

-- ==================== 20261206000073_etapes_evenement.sql ====================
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


-- ==================== 20261206000074_design_rubriques.sql ====================
-- Rubriques du design : Set up, Welcome board, Autres (photos sous « Design de l'événement »)
create table if not exists public.event_design_photos (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  section text not null check (section in ('setup', 'welcome', 'autres')),
  file_path text not null,
  created_by uuid references public.employees (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists event_design_photos_event_idx on public.event_design_photos (event_id, section, created_at);
alter table public.event_design_photos enable row level security;
drop policy if exists edp_read on public.event_design_photos;
create policy edp_read on public.event_design_photos for select to authenticated using (true);
drop policy if exists edp_write on public.event_design_photos;
create policy edp_write on public.event_design_photos for all to authenticated
  using (public.has_perm('events.manage') or public.has_perm('design.manage'))
  with check (public.has_perm('events.manage') or public.has_perm('design.manage'));

-- ==================== 20261206000075_paie_noms_complets.sql ====================
-- Bulletins : nom + prénom repris de la fiche employé actuelle (aussi pour les bulletins publiés)
update public.payslips p
set info = coalesce(p.info, '{}'::jsonb) || jsonb_build_object('first_name', e.first_name, 'last_name', e.last_name)
from public.employees e
where e.id = p.employee_id
  and (p.info ->> 'last_name' is distinct from e.last_name or p.info ->> 'first_name' is distinct from e.first_name);

do $$
declare n int; m int;
begin
  select count(*) into n from public.employees where status = 'actif' and coalesce(trim(last_name), '') = '';
  select count(*) into m from public.payslips where coalesce(trim(info ->> 'last_name'), '') = '';
  raise notice 'Employés actifs sans nom de famille : %, bulletins sans nom : %', n, m;
end $$;

-- ==================== 20261207000076_stock_supprimer.sql ====================
-- La propriétaire peut supprimer un article du stock
drop policy if exists items_delete on public.stock_items;
create policy items_delete on public.stock_items for delete to authenticated using (public.has_perm('finance.view'));

-- ==================== 20261207000100_suivi_commercial.sql ====================
-- =====================================================================
-- BOHEMIA OS : suivi commercial par téléphone et WhatsApp
-- - Appels et rappels (besoin, ce qui est convenu, prochaine action, échéance, responsable)
-- - Recherche de la cliente à partir du numéro (9 derniers chiffres)
-- - Messages WhatsApp préparés (modèles) : Douae envoie elle-même, puis « Fait »
-- - Lien de suivi pour la cliente, sans compte (jeton secret)
-- - Design validé : version exacte, date, canal (lien, WhatsApp, téléphone, sur place) et preuve
-- Aucun e-mail n'est envoyé dans ce parcours (l'e-mail est réservé aux newsletters).
-- =====================================================================

-- Clé de numéro : les 9 derniers chiffres (06 12 34 56 78 = +212 6 12 34 56 78)
create or replace function public.phone_key(p text)
returns text language sql immutable as $$
  select nullif(right(regexp_replace(coalesce(p, ''), '\D', '', 'g'), 9), '')
$$;

alter table public.clients add column if not exists phone_key text generated always as (public.phone_key(phone)) stored;
alter table public.clients add column if not exists whatsapp_key text generated always as (public.phone_key(whatsapp)) stored;
alter table public.events add column if not exists client_phone_key text generated always as (public.phone_key(client_phone)) stored;
create index if not exists clients_phone_key_idx on public.clients (phone_key);
create index if not exists clients_whatsapp_key_idx on public.clients (whatsapp_key);
create index if not exists events_client_phone_key_idx on public.events (client_phone_key);

-- Qui fait le suivi commercial : propriétaire, « Faire les devis » (Douae), gestion clients / événements
create or replace function public.can_follow_clients()
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_perm('finance.view') or public.has_perm('quotes.make') or public.has_perm('clients.manage') or public.has_perm('events.manage')
$$;
revoke execute on function public.can_follow_clients() from public, anon;
grant execute on function public.can_follow_clients() to authenticated;

-- ---------------------------------------------------------------------
-- Appels, rappels et messages WhatsApp
-- ---------------------------------------------------------------------
create table if not exists public.client_followups (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('appel', 'rappel', 'whatsapp')),
  client_id uuid references public.clients (id) on delete set null,
  event_id uuid references public.events (id) on delete set null,
  phone text,
  contact_name text,
  direction text check (direction in ('entrant', 'sortant')),
  need text,                 -- besoin exprimé
  agreed text,               -- ce qui a été convenu
  next_action text,          -- prochaine action
  due_at timestamptz,        -- échéance de la prochaine action
  owner_id uuid references public.employees (id) on delete set null,  -- responsable
  template text,             -- modèle WhatsApp utilisé
  message text,              -- texte préparé
  done_at timestamptz,
  done_by uuid references public.employees (id) on delete set null,
  created_by uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists followups_open_idx on public.client_followups (due_at) where done_at is null;
create index if not exists followups_client_idx on public.client_followups (client_id, created_at desc);
create index if not exists followups_event_idx on public.client_followups (event_id, created_at desc);

alter table public.client_followups enable row level security;
drop policy if exists followups_rw on public.client_followups;
create policy followups_rw on public.client_followups for all to authenticated
  using (public.can_follow_clients()) with check (public.can_follow_clients());
drop trigger if exists t_touch on public.client_followups;
create trigger t_touch before update on public.client_followups for each row execute function public.touch_updated_at();
drop trigger if exists t_audit on public.client_followups;
create trigger t_audit after insert or update or delete on public.client_followups for each row execute function public.audit_trigger();

-- Retrouver la cliente (fiches clients + événements) à partir d'un numéro
create or replace function public.find_by_phone(p_phone text)
returns table (kind text, id uuid, label text, sub text, phone text, event_date date)
language sql stable security definer set search_path = public as $$
  with k as (select public.phone_key(p_phone) as key)
  select 'client', c.id, c.name, coalesce(c.contact_name, c.city), coalesce(c.phone, c.whatsapp), null::date
  from public.clients c, k
  where public.can_follow_clients() and length(k.key) >= 6 and (c.phone_key = k.key or c.whatsapp_key = k.key)
  union all
  select 'event', e.id, e.name, e.client_name, e.client_phone, e.event_date
  from public.events e, k
  where public.can_follow_clients() and length(k.key) >= 6 and e.client_phone_key = k.key
$$;
revoke execute on function public.find_by_phone(text) from public, anon;
grant execute on function public.find_by_phone(text) to authenticated;

-- ---------------------------------------------------------------------
-- Suivi de dossier par la cliente, sans compte
-- ---------------------------------------------------------------------
alter table public.events add column if not exists track_token text unique default encode(extensions.gen_random_bytes(18), 'hex');
update public.events set track_token = encode(extensions.gen_random_bytes(18), 'hex') where track_token is null;
-- Étapes annoncées à la cliente (cochées quand Douae marque le message WhatsApp comme envoyé)
alter table public.events add column if not exists design_started_at timestamptz;
alter table public.events add column if not exists delivery_confirmed_at timestamptz;
alter table public.events add column if not exists delivery_slot text;

-- ---------------------------------------------------------------------
-- Design validé : version exacte, date, canal, qui l'a enregistré
-- ---------------------------------------------------------------------
alter table public.design_proofs add column if not exists validated_channel text
  check (validated_channel is null or validated_channel in ('lien', 'whatsapp', 'telephone', 'sur_place'));
alter table public.design_proofs add column if not exists validated_by uuid references public.employees (id) on delete set null;

-- Validation par le lien : canal « lien »
create or replace function public.proof_client_decide(p_token text, p_ok boolean, p_comment text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not p_ok and coalesce(trim(p_comment), '') = '' then raise exception 'Dites-nous ce qu''il faut modifier'; end if;
  update public.design_proofs set status = case when p_ok then 'valide' else 'a_modifier' end,
    client_comment = nullif(trim(p_comment), ''), decided_at = now(),
    validated_channel = case when p_ok then 'lien' else validated_channel end
  where share_token = p_token and status = 'a_valider';
  if not found then raise exception 'Cette maquette a déjà reçu une réponse'; end if;
end $$;
revoke execute on function public.proof_client_decide(text, boolean, text) from public, anon, authenticated;
grant execute on function public.proof_client_decide(text, boolean, text) to service_role;

-- Validation enregistrée par l'équipe (WhatsApp, téléphone, sur place)
create or replace function public.proof_decide_channel(p_proof uuid, p_channel text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.has_perm('design.manage') or public.has_perm('events.manage') or public.has_perm('quotes.make')) then raise exception 'Permission refusée'; end if;
  if p_channel not in ('whatsapp', 'telephone', 'sur_place') then raise exception 'Canal invalide'; end if;
  update public.design_proofs set status = 'valide', decided_at = now(), validated_channel = p_channel, validated_by = public.current_employee_id()
  where id = p_proof and status = 'a_valider';
  if not found then
    -- déjà validée : on précise seulement le canal s'il manquait
    update public.design_proofs set validated_channel = coalesce(validated_channel, p_channel), validated_by = coalesce(validated_by, public.current_employee_id())
    where id = p_proof and status = 'valide';
    if not found then raise exception 'Cette maquette ne peut pas être validée (à modifier ou remplacée)'; end if;
  end if;
end $$;
revoke execute on function public.proof_decide_channel(uuid, text) from public, anon;
grant execute on function public.proof_decide_channel(uuid, text) to authenticated;

-- Une version validée ne change plus : fichier, titre, version figés (une nouvelle version = nouvelle ligne)
create or replace function public.design_proof_freeze()
returns trigger language plpgsql set search_path = public as $$
begin
  if old.status = 'valide' and (new.file_path is distinct from old.file_path or new.preview_path is distinct from old.preview_path
     or new.version is distinct from old.version or new.title is distinct from old.title or new.decided_at is distinct from old.decided_at) then
    raise exception 'Ce design est validé : sa version est conservée telle quelle. Ajoutez une nouvelle version.';
  end if;
  return new;
end $$;
drop trigger if exists t_freeze on public.design_proofs;
create trigger t_freeze before update on public.design_proofs for each row execute function public.design_proof_freeze();
drop trigger if exists t_audit on public.design_proofs;
create trigger t_audit after insert or update or delete on public.design_proofs for each row execute function public.audit_trigger();

-- ---------------------------------------------------------------------
-- Journal des actions sensibles (téléchargement de PDF, exports, envois…)
-- ---------------------------------------------------------------------
create or replace function public.log_action(p_kind text, p_record text default null, p_summary text default null)
returns void language sql security definer set search_path = public as $$
  insert into public.audit_log (actor_user_id, actor_employee_id, table_name, record_id, action, summary)
  select auth.uid(), public.current_employee_id(), 'action', left(p_record, 100), left(p_kind, 60), left(p_summary, 500)
  where auth.uid() is not null
$$;
revoke execute on function public.log_action(text, text, text) from public, anon;
grant execute on function public.log_action(text, text, text) to authenticated;

-- ==================== 20261207000101_newsletters.sql ====================
-- =====================================================================
-- BOHEMIA OS : newsletters (espace distinct)
-- - Contacts abonnés avec ACCORD enregistré (date + provenance). Aucune inscription automatique :
--   une adresse vue sur un devis ou dans WhatsApp n'inscrit personne.
-- - Brouillons, aperçu, validation par une personne autorisée, puis envoi.
-- - Désabonnement par lien personnel ; les désabonnés sont exclus des envois suivants.
-- - Historique des campagnes et des destinataires.
-- =====================================================================

insert into public.permissions (key, label, module, sort_order) values
  ('newsletter.edit', 'Newsletters : gérer les abonnés et écrire les brouillons', 'Newsletters', 120),
  ('newsletter.approve', 'Newsletters : valider et lancer l''envoi', 'Newsletters', 121)
on conflict (key) do nothing;

create table if not exists public.newsletter_contacts (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  first_name text,
  city text,
  event_types text[] not null default '{}',              -- mariage, anniversaire, corporate…
  brands text[] not null default '{events,birthdays}',  -- events = Bohemia Events, birthdays = Bohemia Birthdays
  consent_at timestamptz not null,                       -- date de l'accord
  consent_source text not null check (length(trim(consent_source)) > 0), -- d'où vient l'accord (formulaire, salon, demande écrite…)
  consent_note text,
  unsubscribed_at timestamptz,
  unsubscribe_token text not null unique default encode(extensions.gen_random_bytes(18), 'hex'),
  created_by uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint nl_email_ok check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  constraint nl_brands_ok check (brands <@ array['events', 'birthdays']::text[] and cardinality(brands) > 0)
);
create unique index if not exists newsletter_contacts_email_idx on public.newsletter_contacts (lower(email));

create table if not exists public.newsletter_campaigns (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  subject text not null,
  body text not null default '',                 -- texte simple : paragraphes séparés par une ligne vide
  brand text not null default 'events' check (brand in ('events', 'birthdays')),
  filter_city text,
  filter_event_type text,
  status text not null default 'brouillon' check (status in ('brouillon', 'a_valider', 'validee', 'envoi', 'envoyee', 'annulee')),
  is_test boolean not null default false,        -- campagne de test : rien ne part, la liste est seulement calculée
  submitted_at timestamptz,
  approved_by uuid references public.employees (id) on delete set null,
  approved_at timestamptz,
  sent_at timestamptz,
  recipients int,
  created_by uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.newsletter_sends (
  id bigint generated always as identity primary key,
  campaign_id uuid not null references public.newsletter_campaigns (id) on delete cascade,
  contact_id uuid references public.newsletter_contacts (id) on delete set null,
  email text not null,
  status text not null default 'a_envoyer' check (status in ('a_envoyer', 'envoye', 'erreur', 'simule')),
  error text,
  sent_at timestamptz,
  unique (campaign_id, contact_id)
);

drop trigger if exists t_touch on public.newsletter_contacts;
create trigger t_touch before update on public.newsletter_contacts for each row execute function public.touch_updated_at();
drop trigger if exists t_touch on public.newsletter_campaigns;
create trigger t_touch before update on public.newsletter_campaigns for each row execute function public.touch_updated_at();
drop trigger if exists t_audit on public.newsletter_contacts;
create trigger t_audit after insert or update or delete on public.newsletter_contacts for each row execute function public.audit_trigger();
drop trigger if exists t_audit on public.newsletter_campaigns;
create trigger t_audit after insert or update or delete on public.newsletter_campaigns for each row execute function public.audit_trigger();

alter table public.newsletter_contacts enable row level security;
alter table public.newsletter_campaigns enable row level security;
alter table public.newsletter_sends enable row level security;

create or replace function public.can_newsletter()
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_perm('newsletter.edit') or public.has_perm('newsletter.approve') or public.has_perm('finance.view')
$$;
revoke execute on function public.can_newsletter() from public, anon;
grant execute on function public.can_newsletter() to authenticated;

drop policy if exists nl_contacts_rw on public.newsletter_contacts;
create policy nl_contacts_rw on public.newsletter_contacts for all to authenticated using (public.can_newsletter()) with check (public.can_newsletter());
drop policy if exists nl_campaigns_read on public.newsletter_campaigns;
create policy nl_campaigns_read on public.newsletter_campaigns for select to authenticated using (public.can_newsletter());
drop policy if exists nl_campaigns_write on public.newsletter_campaigns;
-- Écriture des brouillons seulement ; la validation et l'envoi passent par les fonctions ci-dessous
create policy nl_campaigns_write on public.newsletter_campaigns for insert to authenticated with check (public.can_newsletter() and status = 'brouillon');
drop policy if exists nl_campaigns_update on public.newsletter_campaigns;
create policy nl_campaigns_update on public.newsletter_campaigns for update to authenticated
  using (public.can_newsletter() and status in ('brouillon', 'a_valider')) with check (public.can_newsletter() and status in ('brouillon', 'a_valider'));
drop policy if exists nl_sends_read on public.newsletter_sends;
create policy nl_sends_read on public.newsletter_sends for select to authenticated using (public.can_newsletter());

-- Destinataires d'une campagne : accord présent, pas désabonné, marque et filtres respectés
create or replace function public.newsletter_recipients(p_campaign uuid)
returns table (contact_id uuid, email text, first_name text, unsubscribe_token text)
language sql stable security definer set search_path = public as $$
  select c.id, c.email, c.first_name, c.unsubscribe_token
  from public.newsletter_campaigns k
  join public.newsletter_contacts c on k.brand = any (c.brands)
  where k.id = p_campaign
    and public.can_newsletter()
    and c.unsubscribed_at is null
    and c.consent_at is not null
    and (k.filter_city is null or lower(c.city) = lower(k.filter_city))
    and (k.filter_event_type is null or k.filter_event_type = any (c.event_types))
  order by c.email
$$;
revoke execute on function public.newsletter_recipients(uuid) from public, anon;
grant execute on function public.newsletter_recipients(uuid) to authenticated;

-- Validation par une personne autorisée (pas celle qui a écrit, sauf la propriétaire)
create or replace function public.newsletter_approve(p_campaign uuid)
returns void language plpgsql security definer set search_path = public as $$
declare k public.newsletter_campaigns;
begin
  if not (public.has_perm('newsletter.approve') or public.has_perm('finance.view')) then raise exception 'Seule une personne autorisée peut valider l''envoi'; end if;
  select * into k from public.newsletter_campaigns where id = p_campaign for update;
  if k.id is null then raise exception 'Campagne introuvable'; end if;
  if k.status not in ('brouillon', 'a_valider') then raise exception 'Cette campagne est déjà validée ou envoyée'; end if;
  if coalesce(trim(k.subject), '') = '' or coalesce(trim(k.body), '') = '' then raise exception 'Ajoutez un objet et un texte avant de valider'; end if;
  update public.newsletter_campaigns set status = 'validee', approved_by = public.current_employee_id(), approved_at = now() where id = p_campaign;
end $$;
revoke execute on function public.newsletter_approve(uuid) from public, anon;
grant execute on function public.newsletter_approve(uuid) to authenticated;

-- Prépare l'envoi : fige la liste (une ligne par destinataire) ; l'envoi réel est fait par le serveur
create or replace function public.newsletter_prepare(p_campaign uuid)
returns int language plpgsql security definer set search_path = public as $$
declare k public.newsletter_campaigns; n int;
begin
  if not (public.has_perm('newsletter.approve') or public.has_perm('finance.view')) then raise exception 'Permission refusée'; end if;
  select * into k from public.newsletter_campaigns where id = p_campaign for update;
  if k.status <> 'validee' then raise exception 'La campagne doit d''abord être validée'; end if;
  insert into public.newsletter_sends (campaign_id, contact_id, email, status)
  select p_campaign, r.contact_id, r.email, case when k.is_test then 'simule' else 'a_envoyer' end
  from public.newsletter_recipients(p_campaign) r
  on conflict (campaign_id, contact_id) do nothing;
  select count(*) into n from public.newsletter_sends where campaign_id = p_campaign;
  update public.newsletter_campaigns set status = case when k.is_test then 'envoyee' else 'envoi' end, recipients = n,
    sent_at = case when k.is_test then now() else sent_at end where id = p_campaign;
  return n;
end $$;
revoke execute on function public.newsletter_prepare(uuid) from public, anon;
grant execute on function public.newsletter_prepare(uuid) to authenticated;

-- Désabonnement par le lien personnel (appelé côté serveur, sans compte)
create or replace function public.newsletter_unsubscribe(p_token text)
returns text language plpgsql security definer set search_path = public as $$
declare v text;
begin
  update public.newsletter_contacts set unsubscribed_at = coalesce(unsubscribed_at, now()) where unsubscribe_token = p_token returning email into v;
  return v;
end $$;
revoke execute on function public.newsletter_unsubscribe(text) from public, anon, authenticated;
grant execute on function public.newsletter_unsubscribe(text) to service_role;

-- La propriétaire valide ; l'équipe commerciale prépare
insert into public.employee_permissions (employee_id, permission, granted)
select id, 'newsletter.edit', true from public.employees where status = 'actif' and first_name ilike 'doua%'
on conflict (employee_id, permission) do nothing;

-- ==================== 20261207000102_pointage_telephone.sql ====================
-- =====================================================================
-- BOHEMIA OS : pointage depuis le téléphone (accueil employé)
-- Décision du 6 déc : autorisé, mais SEULEMENT sur le wifi du bureau
-- (company_settings.office_ips). Mêmes règles que le kiosque : arrivée,
-- sorties avec motif / retour, départ ; une arrivée par jour.
-- Les ordinateurs-kiosques continuent de fonctionner comme avant.
-- =====================================================================

alter table public.time_punches drop constraint if exists time_punches_source_check;
alter table public.time_punches add constraint time_punches_source_check check (source in ('kiosque', 'correction', 'telephone'));

create or replace function public.self_punch(p_employee uuid, p_kind public.punch_kind, p_ip text, p_motif text default null)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_last public.punch_kind;
  v_today date := public.local_today();
  v_now timestamptz := now();
  v_day public.attendance_days;
  v_emp public.employees;
  v_local time := (now() at time zone 'Africa/Casablanca')::time;
  v_ws public.work_schedules;
  v_ips text[];
begin
  select * into v_emp from public.employees where id = p_employee and status = 'actif';
  if v_emp.id is null then return jsonb_build_object('ok', false, 'error', 'Compte inactif.'); end if;

  -- Wifi du bureau obligatoire (si aucune adresse n'est enregistrée, le téléphone ne peut pas pointer)
  select office_ips into v_ips from public.company_settings limit 1;
  if coalesce(array_length(v_ips, 1), 0) = 0 then
    return jsonb_build_object('ok', false, 'error', 'Le wifi du bureau n''est pas encore enregistré. Pointez sur l''ordinateur du bureau.');
  end if;
  if not (coalesce(p_ip, '') = any (v_ips)) then
    return jsonb_build_object('ok', false, 'error', 'Connectez-vous au wifi du bureau pour pointer.');
  end if;

  select kind into v_last from public.time_punches
  where employee_id = p_employee and work_date = v_today and not voided
  order by punched_at desc limit 1;

  if p_kind = 'arrivee' and v_last is not null then
    return jsonb_build_object('ok', false, 'error', 'Arrivée déjà enregistrée aujourd''hui.');
  elsif p_kind = 'sortie' and (v_last is null or v_last not in ('arrivee', 'retour')) then
    return jsonb_build_object('ok', false, 'error', 'Vous devez être présent pour déclarer une sortie.');
  elsif p_kind = 'retour' and (v_last is distinct from 'sortie') then
    return jsonb_build_object('ok', false, 'error', 'Aucune sortie en cours.');
  elsif p_kind = 'depart' and (v_last is null or v_last not in ('arrivee', 'retour')) then
    return jsonb_build_object('ok', false, 'error', case when v_last = 'depart' then 'Départ déjà enregistré.' when v_last = 'sortie' then 'Pointez votre retour avant le départ.' else 'Aucune arrivée enregistrée aujourd''hui.' end);
  end if;

  if p_kind = 'sortie' then
    if p_motif is null or p_motif not in ('pause', 'achat', 'deplacement', 'visite_client', 'autre') then
      return jsonb_build_object('ok', false, 'error', 'Choisissez le motif de la sortie.');
    end if;
    if p_motif = 'pause' then
      select * into v_ws from public.work_schedules where is_default limit 1;
      if v_local < coalesce(v_ws.break_from, '11:00'::time) or v_local > coalesce(v_ws.break_to, '15:00'::time) then
        return jsonb_build_object('ok', false, 'error', format('La pause se prend entre %s et %s.',
          to_char(coalesce(v_ws.break_from, '11:00'::time), 'HH24"h"MI'), to_char(coalesce(v_ws.break_to, '15:00'::time), 'HH24"h"MI')));
      end if;
      if exists (select 1 from public.time_punches where employee_id = p_employee and work_date = v_today and not voided and kind = 'sortie' and motif = 'pause') then
        return jsonb_build_object('ok', false, 'error', 'Pause déjà prise aujourd''hui.');
      end if;
    end if;
  end if;

  insert into public.time_punches (employee_id, work_date, kind, punched_at, source, motif)
  values (p_employee, v_today, p_kind, v_now, 'telephone', case when p_kind = 'sortie' then p_motif end);

  perform public.recompute_attendance_day(p_employee, v_today);
  select * into v_day from public.attendance_days where employee_id = p_employee and work_date = v_today;
  return jsonb_build_object('ok', true, 'kind', p_kind, 'at', v_now, 'status', v_day.status, 'late_minutes', v_day.late_minutes);
end $$;
-- Appelée uniquement par le serveur (qui lit l'adresse réseau et l'employé connecté)
revoke execute on function public.self_punch(uuid, public.punch_kind, text, text) from public, anon, authenticated;
grant execute on function public.self_punch(uuid, public.punch_kind, text, text) to service_role;

-- ---------------------------------------------------------------------
-- Correction : l'employé autorisé voit bien SON bulletin publié.
-- (La règle lisait employee_payroll, que seule la propriétaire peut lire : le bulletin restait invisible.)
-- Un collègue ne voit toujours rien.
-- ---------------------------------------------------------------------
create or replace function public.my_slips_visible()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select ep.show_slips from public.employee_payroll ep where ep.employee_id = public.current_employee_id()), false)
$$;
revoke execute on function public.my_slips_visible() from public, anon;
grant execute on function public.my_slips_visible() to authenticated;
drop policy if exists payslips_self on public.payslips;
create policy payslips_self on public.payslips for select to authenticated
  using (status = 'publie' and employee_id = public.current_employee_id() and public.my_slips_visible());

-- ==================== 20261207000103_etiquettes_scan.sql ====================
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

-- ==================== 20261207000104_terrain_hors_connexion.sql ====================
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

-- ==================== 20261207000105_depenses_personnel.sql ====================
-- =====================================================================
-- BOHEMIA OS : dépenses du personnel + factures fournisseurs à réclamer
-- - Chaque employé (ex. Aymane) saisit SES dépenses, joint le ticket, coche « facture à réclamer ».
-- - Il ne voit que ses propres lignes (jamais la caisse ni les autres).
-- - La propriétaire valide ou refuse. Après validation, plus de modification par l'employé :
--   une correction passe par la propriétaire, avec un motif, et reste tracée (avant / après).
-- - Rappel chaque lundi 9 h : factures encore à réclamer depuis plus de 7 jours.
-- Rejouable.
-- =====================================================================

insert into storage.buckets (id, name, public, file_size_limit) values ('expense-docs', 'expense-docs', false, 15728640)
on conflict (id) do nothing;

create table if not exists public.staff_expenses (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees (id) on delete cascade default public.current_employee_id(),
  spent_on date not null default public.local_today(),
  label text not null check (length(trim(label)) > 0 and length(label) <= 300),
  supplier text,
  amount numeric(12, 2) not null check (amount > 0 and amount < 1000000),
  paid_with text not null default 'especes' check (paid_with in ('especes', 'carte', 'perso', 'virement')),
  event_id uuid references public.events (id) on delete set null,
  ticket_path text,
  invoice_status text not null default 'pas_besoin' check (invoice_status in ('pas_besoin', 'a_reclamer', 'recue')),
  invoice_path text,
  invoice_received_at timestamptz,
  status text not null default 'soumise' check (status in ('soumise', 'validee', 'refusee')),
  decided_by uuid references public.employees (id) on delete set null,
  decided_at timestamptz,
  decision_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists staff_expenses_emp_idx on public.staff_expenses (employee_id, spent_on desc);
create index if not exists staff_expenses_invoice_idx on public.staff_expenses (invoice_status) where invoice_status = 'a_reclamer';
alter table public.staff_expenses enable row level security;

drop policy if exists sexp_read on public.staff_expenses;
create policy sexp_read on public.staff_expenses for select to authenticated
  using (employee_id = public.current_employee_id() or public.has_perm('finance.view'));
drop policy if exists sexp_insert on public.staff_expenses;
create policy sexp_insert on public.staff_expenses for insert to authenticated
  with check (employee_id = public.current_employee_id() and status = 'soumise');
-- L'employé ne modifie que ses lignes encore « soumise » ; la propriétaire passe par les fonctions
drop policy if exists sexp_update on public.staff_expenses;
create policy sexp_update on public.staff_expenses for update to authenticated
  using (employee_id = public.current_employee_id() and status = 'soumise')
  with check (employee_id = public.current_employee_id() and status = 'soumise');
drop policy if exists sexp_delete on public.staff_expenses;
create policy sexp_delete on public.staff_expenses for delete to authenticated
  using (employee_id = public.current_employee_id() and status = 'soumise');

drop trigger if exists t_audit on public.staff_expenses;
create trigger t_audit after insert or update or delete on public.staff_expenses for each row execute function public.audit_trigger();

-- Corrections après validation : jamais effacées
create table if not exists public.staff_expense_corrections (
  id uuid primary key default gen_random_uuid(),
  expense_id uuid not null references public.staff_expenses (id) on delete cascade,
  field text not null,
  before_value text,
  after_value text,
  reason text not null check (length(trim(reason)) > 0),
  by_employee uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now()
);
alter table public.staff_expense_corrections enable row level security;
drop policy if exists sexpc_read on public.staff_expense_corrections;
create policy sexpc_read on public.staff_expense_corrections for select to authenticated
  using (public.has_perm('finance.view') or exists (select 1 from public.staff_expenses e where e.id = expense_id and e.employee_id = public.current_employee_id()));

-- Garde-fou : une dépense validée ne change plus, sauf facture reçue et corrections tracées
create or replace function public.staff_expense_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if old.status = 'validee' and current_setting('bohemia.expense_correction', true) is distinct from 'on'
     and (new.amount, new.label, new.spent_on, new.employee_id, new.paid_with) is distinct from (old.amount, old.label, old.spent_on, old.employee_id, old.paid_with) then
    raise exception 'Dépense validée : passez par « Corriger » (motif obligatoire).';
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists t_guard on public.staff_expenses;
create trigger t_guard before update on public.staff_expenses for each row execute function public.staff_expense_guard();

create or replace function public.staff_expense_decide(p_id uuid, p_ok boolean, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare e public.staff_expenses;
begin
  if not public.has_perm('finance.view') then raise exception 'Permission refusée'; end if;
  select * into e from public.staff_expenses where id = p_id for update;
  if e.id is null then raise exception 'Dépense introuvable'; end if;
  if e.status <> 'soumise' then raise exception 'Déjà décidée'; end if;
  update public.staff_expenses set status = case when p_ok then 'validee' else 'refusee' end, decided_by = public.current_employee_id(), decided_at = now(),
    decision_note = nullif(trim(p_note), '') where id = p_id;
  perform public.notify(e.employee_id, 'depense', case when p_ok then 'Dépense validée' else 'Dépense refusée' end,
    e.label || coalesce(' : ' || nullif(trim(p_note), ''), ''), '/depenses', 'depense-' || p_id);
end $$;

create or replace function public.staff_expense_correct(p_id uuid, p_amount numeric, p_label text, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare e public.staff_expenses;
begin
  if not public.has_perm('finance.view') then raise exception 'Permission refusée'; end if;
  if length(trim(coalesce(p_reason, ''))) = 0 then raise exception 'Motif obligatoire'; end if;
  select * into e from public.staff_expenses where id = p_id for update;
  if e.id is null then raise exception 'Dépense introuvable'; end if;
  perform set_config('bohemia.expense_correction', 'on', true);
  if p_amount is not null and p_amount <> e.amount then
    insert into public.staff_expense_corrections (expense_id, field, before_value, after_value, reason) values (p_id, 'montant', e.amount::text, p_amount::text, trim(p_reason));
    update public.staff_expenses set amount = p_amount where id = p_id;
  end if;
  if nullif(trim(p_label), '') is not null and trim(p_label) <> e.label then
    insert into public.staff_expense_corrections (expense_id, field, before_value, after_value, reason) values (p_id, 'libellé', e.label, trim(p_label), trim(p_reason));
    update public.staff_expenses set label = trim(p_label) where id = p_id;
  end if;
  perform set_config('bohemia.expense_correction', 'off', true);
end $$;

-- Facture reçue (l'employé pour ses lignes, ou la propriétaire)
create or replace function public.staff_expense_invoice(p_id uuid, p_path text)
returns void language plpgsql security definer set search_path = public as $$
declare e public.staff_expenses;
begin
  select * into e from public.staff_expenses where id = p_id for update;
  if e.id is null or not (e.employee_id = public.current_employee_id() or public.has_perm('finance.view')) then raise exception 'Permission refusée'; end if;
  update public.staff_expenses set invoice_status = 'recue', invoice_received_at = now(), invoice_path = coalesce(p_path, invoice_path) where id = p_id;
end $$;

revoke execute on function public.staff_expense_decide(uuid, boolean, text) from public, anon;
revoke execute on function public.staff_expense_correct(uuid, numeric, text, text) from public, anon;
revoke execute on function public.staff_expense_invoice(uuid, text) from public, anon;
grant execute on function public.staff_expense_decide(uuid, boolean, text) to authenticated;
grant execute on function public.staff_expense_correct(uuid, numeric, text, text) to authenticated;
grant execute on function public.staff_expense_invoice(uuid, text) to authenticated;

-- Rappel hebdomadaire : factures à réclamer depuis plus de 7 jours (employé concerné + propriétaire)
create or replace function public.invoice_claim_reminders()
returns int language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; v_week text := to_char(now(), 'IYYY-IW');
begin
  for r in select employee_id, count(*) c from public.staff_expenses
           where invoice_status = 'a_reclamer' and status <> 'refusee' and created_at < now() - interval '7 days' group by employee_id loop
    perform public.notify(r.employee_id, 'facture_a_reclamer', r.c || ' facture(s) fournisseur à réclamer',
      'Demandez la facture au fournisseur puis touchez « Facture reçue ».', '/depenses?vue=factures', 'fact-' || v_week);
    n := n + 1;
  end loop;
  for r in select o.employee_id, (select count(*) from public.staff_expenses where invoice_status = 'a_reclamer' and status <> 'refusee') c
           from public.finance_owner o loop
    if r.c > 0 then
      perform public.notify(r.employee_id, 'facture_a_reclamer', r.c || ' facture(s) fournisseur à réclamer', null, '/depenses?vue=factures', 'fact-owner-' || v_week);
    end if;
  end loop;
  return n;
end $$;
revoke execute on function public.invoice_claim_reminders() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('bohemia-factures') where exists (select 1 from cron.job where jobname = 'bohemia-factures');
    perform cron.schedule('bohemia-factures', '0 8 * * 1', 'select public.invoice_claim_reminders()');
  end if;
end $$;

-- ==================== 20261207000200_vitesse_rls.sql ====================
-- Vitesse : les règles d'accès (RLS) appelaient has_perm(), current_employee_id(), is_admin()…
-- pour CHAQUE ligne lue. En les écrivant « (select fonction()) », Postgres ne les calcule
-- qu'une fois par requête (et peut utiliser les index, ex. notifications du destinataire).
-- Même résultat, mêmes droits : seule la façon de calculer change.
do $$
declare
  r record;
  pat constant text := '(?<!SELECT )\m(public\.)?(has_perm\(''[a-z_.]+''::text\)|current_employee_id\(\)|is_admin\(\)|can_order_print\(\)|can_move_stock\(\)|my_slips_visible\(\))';
  q text; c text; sql text;
begin
  perform set_config('search_path', 'public, extensions', true);
  for r in
    select schemaname, tablename, policyname, qual, with_check
    from pg_policies
    where schemaname in ('public', 'storage')
      and (coalesce(qual, '') ~ pat or coalesce(with_check, '') ~ pat)
  loop
    q := regexp_replace(r.qual, pat, '( SELECT \& AS v)', 'g');
    c := regexp_replace(r.with_check, pat, '( SELECT \& AS v)', 'g');
    sql := format('alter policy %I on %I.%I', r.policyname, r.schemaname, r.tablename);
    if q is not null then sql := sql || format(' using (%s)', q); end if;
    if c is not null then sql := sql || format(' with check (%s)', c); end if;
    execute sql;
  end loop;
end $$;

-- Tâches : la règle de lecture passait par can_see_task(id) pour chaque tâche (plusieurs requêtes par ligne).
-- Même règle, écrite directement : voir tout (tasks.view_all), ses tâches, celles qu'on a créées,
-- celles de ses départements, ou celles où l'on est collaborateur.
create or replace function public.my_task_ids_as_collaborator()
returns setof uuid language sql stable security definer set search_path = public as $$
  select c.task_id from public.task_collaborators c where c.employee_id = public.current_employee_id()
$$;

drop policy if exists tasks_read on public.tasks;
create policy tasks_read on public.tasks for select to authenticated using (
  (select public.has_perm('tasks.view_all'))
  or assignee_id = (select public.current_employee_id())
  or created_by = (select public.current_employee_id())
  or department_id in (select public.managed_department_ids())
  or id in (select public.my_task_ids_as_collaborator())
);

create index if not exists task_collaborators_employee_idx on public.task_collaborators (employee_id);
create index if not exists tasks_assignee_idx on public.tasks (assignee_id);
create index if not exists tasks_created_by_idx on public.tasks (created_by);

-- ==================== 20261207000300_stand_fontaine_chocolat.sql ====================
-- Stand fontaine chocolat (7 déc) : brochettes de fruits et marshmallow, 1 500 DH pour 20 pers.
-- puis 75 DH par personne en plus. Fait par Bohemia. Rejouable sans risque.
insert into public.activity_catalog (code, category, name, emoji, price, per_person, flat, from_price, sort_order, made_by) values
  ('fontaine', 'stand', 'Stand fontaine chocolat (brochettes fruits et marshmallow)', '🍫', 1500, 75, false, false, 375, 'Bohemia')
on conflict (code) do nothing;

insert into public.formulas (code, category, name, description, included, pricing, made_by, sort_order) values
  ('bb-fontaine', 'Stands', 'Stand fontaine chocolat (brochettes fruits et marshmallow)', 'Prix pour 20 personnes minimum, puis supplément par personne. 1 portion par personne.', '[]'::jsonb, '{"mode": "stand", "base": 1500, "min": 20, "per_pers": 75}'::jsonb, 'Bohemia', 138)
on conflict (code) do nothing;

-- ==================== 20261208000077_inventaire_7dec.sql ====================
-- Inventaire du 7 déc (photos de la propriétaire) : vaisselle, emballages, déco, néons, lumières, figurines polystyrène, ballons et gonfleurs, stand.
-- Une même photo envoyée plusieurs fois = un seul article. Le chiffre sur la photo = quantité.
update public.stock_categories set name = 'Ballons et gonfleurs' where name = 'Ballons'
  and not exists (select 1 from public.stock_categories where name = 'Ballons et gonfleurs');
insert into public.stock_categories (name, icon, color, sort_order)
select 'Vaisselle, plateaux et emballages', 'box', 'teal', 75 where not exists (select 1 from public.stock_categories where name = 'Vaisselle, plateaux et emballages');
insert into public.stock_categories (name, icon, color, sort_order)
select 'Stands', 'gift', 'rose', 95 where not exists (select 1 from public.stock_categories where name = 'Stands');
insert into public.stock_categories (name, icon, color, sort_order)
select 'Ballons et gonfleurs', 'balloon', 'plum', 90 where not exists (select 1 from public.stock_categories where name = 'Ballons et gonfleurs');
insert into public.stock_categories (name, icon, color, sort_order)
select 'Décoration', 'sparkles', 'rose', 80 where not exists (select 1 from public.stock_categories where name = 'Décoration');
insert into public.stock_categories (name, icon, color, sort_order)
select 'Lumières', 'light', 'ochre', 100 where not exists (select 1 from public.stock_categories where name = 'Lumières');
insert into public.stock_categories (name, icon, color, sort_order)
select 'Figurines polypro', 'shapes', 'plum', 30 where not exists (select 1 from public.stock_categories where name = 'Figurines polypro');

insert into public.stock_items (code, name, category_id, color, material, qty_good, unit, photo_path, photo_paths, notes)
select v.code, v.name, (select id from public.stock_categories c where c.name = v.cat limit 1),
       v.color, v.material, v.qty, v.unit, v.p1, v.p2::text[], nullif(v.note, '')
from (values
  ('VAI-01', 'Plateau rond transparent ajouré', 'Vaisselle, plateaux et emballages', 'Transparent', 'Acrylique', 2, 'pièce', '/catalogue/inventaire/vai-01-1.jpg', '{}', ''),
  ('VAI-02', 'Ramequin en terre cuite', 'Vaisselle, plateaux et emballages', 'Terracotta', 'Terre cuite', 21, 'pièce', '/catalogue/inventaire/vai-02-1.jpg', '{}', ''),
  ('VAI-03', 'Verre à pied rose ciselé', 'Vaisselle, plateaux et emballages', 'Rose', 'Verre', 10, 'pièce', '/catalogue/inventaire/vai-03-1.jpg', '{}', ''),
  ('VAI-04', 'Verre à pied transparent fleur de lys', 'Vaisselle, plateaux et emballages', 'Transparent', 'Verre', 2, 'pièce', '/catalogue/inventaire/vai-04-1.jpg', '{}', ''),
  ('VAI-05', 'Verre à pied vert anis fleur de lys', 'Vaisselle, plateaux et emballages', 'Vert anis', 'Verre', 3, 'pièce', '/catalogue/inventaire/vai-05-1.jpg', '{}', ''),
  ('VAI-06', 'Plat carré en verre martelé', 'Vaisselle, plateaux et emballages', 'Transparent', 'Verre', 7, 'pièce', '/catalogue/inventaire/vai-06-1.jpg', '{}', ''),
  ('VAI-07', 'Plat ovale blanc à perles', 'Vaisselle, plateaux et emballages', 'Blanc', 'Céramique', 11, 'pièce', '/catalogue/inventaire/vai-07-1.jpg', '{}', ''),
  ('VAI-08', 'Coupelle en verre festonnée liseré doré', 'Vaisselle, plateaux et emballages', 'Transparent, doré', 'Verre', 14, 'pièce', '/catalogue/inventaire/vai-08-1.jpg', '{}', ''),
  ('VAI-09', 'Plat rond en verre torsadé', 'Vaisselle, plateaux et emballages', 'Transparent', 'Verre', 12, 'pièce', '/catalogue/inventaire/vai-09-1.jpg', '{}', ''),
  ('VAI-10', 'Assiette blanche', 'Vaisselle, plateaux et emballages', 'Blanc', 'Porcelaine', 3, 'pièce', '/catalogue/inventaire/vai-10-1.jpg', '{/catalogue/inventaire/vai-10-2.jpg}', ''),
  ('VAI-11', 'Assiette « Los Angeles » rose', 'Vaisselle, plateaux et emballages', 'Rose', 'Mélamine', 4, 'pièce', '/catalogue/inventaire/vai-11-1.jpg', '{}', ''),
  ('VAI-12', 'Assiette à rayures roses (grand modèle)', 'Vaisselle, plateaux et emballages', 'Rose et crème', 'Céramique', 1, 'pièce', '/catalogue/inventaire/vai-12-1.jpg', '{}', 'Quantité à confirmer.'),
  ('VAI-13', 'Plateau rond en verre ciselé', 'Vaisselle, plateaux et emballages', 'Transparent', 'Verre', 7, 'pièce', '/catalogue/inventaire/vai-13-1.jpg', '{}', ''),
  ('VAI-14', 'Assiette crème', 'Vaisselle, plateaux et emballages', 'Crème', 'Céramique', 8, 'pièce', '/catalogue/inventaire/vai-14-1.jpg', '{}', ''),
  ('VAI-15', 'Tasse et soucoupe en verre', 'Vaisselle, plateaux et emballages', 'Transparent', 'Verre', 9, 'ensemble', '/catalogue/inventaire/vai-15-1.jpg', '{}', ''),
  ('EMB-01', 'Gobelets « 70 & Fabulous »', 'Vaisselle, plateaux et emballages', 'Transparent', 'Plastique', 10, 'pièce', '/catalogue/inventaire/emb-01-1.jpg', '{}', ''),
  ('EMB-02', 'Fourchettes en bois', 'Vaisselle, plateaux et emballages', 'Bois', 'Bois', 50, 'pièce', '/catalogue/inventaire/emb-02-1.jpg', '{}', ''),
  ('EMB-03', 'Barquettes kraft', 'Vaisselle, plateaux et emballages', 'Kraft', 'Carton', 34, 'pièce', '/catalogue/inventaire/emb-03-1.jpg', '{/catalogue/inventaire/emb-03-2.jpg}', 'Deux modèles en photo (à 2 cases et carrée) : vérifier le nombre de chaque.'),
  ('EMB-04', 'Gobelets kraft', 'Vaisselle, plateaux et emballages', 'Kraft', 'Carton', 25, 'pièce', '/catalogue/inventaire/emb-04-1.jpg', '{}', ''),
  ('EMB-05', 'Gobelets blancs', 'Vaisselle, plateaux et emballages', 'Blanc', 'Carton', 32, 'pièce', '/catalogue/inventaire/emb-05-1.jpg', '{}', ''),
  ('EMB-06', 'Gobelets blancs (lot de 20)', 'Vaisselle, plateaux et emballages', 'Blanc', 'Carton', 20, 'pièce', '/catalogue/inventaire/emb-06-1.jpg', '{}', ''),
  ('EMB-07', 'Gobelets motif café', 'Vaisselle, plateaux et emballages', 'Crème et noir', 'Carton', 50, 'pièce', '/catalogue/inventaire/emb-07-1.jpg', '{}', ''),
  ('EMB-08', 'Gobelets Maroc 2025', 'Vaisselle, plateaux et emballages', 'Rouge et vert', 'Carton', 36, 'pièce', '/catalogue/inventaire/emb-08-1.jpg', '{}', ''),
  ('EMB-09', 'Gobelets noirs et rouges', 'Vaisselle, plateaux et emballages', 'Noir et rouge', 'Carton', 5, 'pièce', '/catalogue/inventaire/emb-09-1.jpg', '{}', ''),
  ('EMB-10', 'Emballages kraft trapézoïdaux', 'Vaisselle, plateaux et emballages', 'Kraft', 'Carton', 20, 'pièce', '/catalogue/inventaire/emb-10-1.jpg', '{}', ''),
  ('VAS-11', 'Bouteille en verre losanges', 'Décoration', 'Transparent', 'Verre', 2, 'pièce', '/catalogue/inventaire/vas-11-1.jpg', '{}', ''),
  ('VAS-12', 'Carafe en verre', 'Décoration', 'Transparent', 'Verre', 26, 'pièce', '/catalogue/inventaire/vas-12-1.jpg', '{}', ''),
  ('VAS-13', 'Vase en terre cuite', 'Décoration', 'Terracotta', 'Terre cuite', 1, 'pièce', '/catalogue/inventaire/vas-13-1.jpg', '{}', ''),
  ('NEO-13', 'Néon A&B', 'Décoration', 'Blanc', 'Néon LED', 1, 'pièce', '/catalogue/inventaire/neo-13-1.jpg', '{}', 'Quantité à confirmer.'),
  ('NEO-14', 'Néon initiales calligraphiées', 'Décoration', 'Blanc', 'Néon LED', 1, 'pièce', '/catalogue/inventaire/neo-14-1.jpg', '{}', 'Quantité à confirmer.'),
  ('NEO-15', 'Néon C&H', 'Décoration', 'Blanc chaud', 'Néon LED', 1, 'pièce', '/catalogue/inventaire/neo-15-1.jpg', '{}', 'Quantité à confirmer.'),
  ('DEC-16', 'Champignons décoratifs', 'Décoration', 'Rouge et blanc', null, 10, 'pièce', '/catalogue/inventaire/dec-16-1.jpg', '{}', ''),
  ('DEC-17', 'Lanterne nude', 'Décoration', 'Nude', 'Métal', 2, 'pièce', '/catalogue/inventaire/dec-17-1.jpg', '{}', ''),
  ('DEC-18', 'Rouleaux dorés', 'Décoration', 'Doré', null, 2, 'pièce', '/catalogue/inventaire/dec-18-1.jpg', '{}', ''),
  ('DEC-19', 'Tarbouche bleu marine', 'Décoration', 'Bleu marine', 'Feutre', 6, 'pièce', '/catalogue/inventaire/dec-19-1.jpg', '{}', ''),
  ('LUM-02', 'Guirlande guinguette', 'Lumières', 'Noir, ampoules blanches', null, 1, 'pièce', '/catalogue/inventaire/lum-02-1.jpg', '{}', 'Quantité à confirmer.'),
  ('LUM-03', 'Projecteur LED 50 W', 'Lumières', 'Noir', null, 1, 'pièce', '/catalogue/inventaire/lum-03-1.jpg', '{}', 'Quantité à confirmer.'),
  ('STD-01', 'Stand barbe à papa « Circus »', 'Stands', 'Rouge', null, 1, 'pièce', '/catalogue/inventaire/std-01-1.jpg', '{}', ''),
  ('FIG-01', 'Oie au ruban vert', 'Figurines polypro', 'Blanc, ruban vert', 'Polystyrène', 1, 'pièce', '/catalogue/inventaire/fig-01-1.jpg', '{}', ''),
  ('FIG-02', 'Oie au ruban rose', 'Figurines polypro', 'Blanc, ruban rose', 'Polystyrène', 1, 'pièce', '/catalogue/inventaire/fig-02-1.jpg', '{}', ''),
  ('FIG-03', 'Petite oie au ruban ivoire', 'Figurines polypro', 'Blanc, ruban ivoire', 'Polystyrène', 2, 'pièce', '/catalogue/inventaire/fig-03-1.jpg', '{}', ''),
  ('FIG-04', 'Grande oie au ruban ivoire', 'Figurines polypro', 'Blanc, ruban ivoire', 'Polystyrène', 2, 'pièce', '/catalogue/inventaire/fig-04-1.jpg', '{}', ''),
  ('FIG-05', 'Lapin au ruban rose', 'Figurines polypro', 'Blanc, ruban rose', 'Polystyrène', 9, 'pièce', '/catalogue/inventaire/fig-05-1.jpg', '{}', ''),
  ('GON-01', 'Gonfleur électrique bleu', 'Ballons et gonfleurs', 'Bleu', null, 1, 'pièce', '/catalogue/inventaire/gon-01-1.jpg', '{}', ''),
  ('GON-02', 'Gonfleur électrique rose et bleu', 'Ballons et gonfleurs', 'Rose et bleu', null, 5, 'pièce', '/catalogue/inventaire/gon-02-1.jpg', '{}', ''),
  ('GON-03', 'Gonfleur électrique orange', 'Ballons et gonfleurs', 'Orange', null, 1, 'pièce', '/catalogue/inventaire/gon-03-1.jpg', '{}', 'Quantité à confirmer.'),
  ('BAL-01', 'Ballons bleu ciel · pot', 'Ballons et gonfleurs', 'Bleu ciel', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-01-1.jpg', '{}', ''),
  ('BAL-02', 'Ballons bleu ciel clair · pot', 'Ballons et gonfleurs', 'Bleu ciel clair', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-02-1.jpg', '{}', ''),
  ('BAL-03', 'Ballons rouge · pot', 'Ballons et gonfleurs', 'Rouge', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-03-1.jpg', '{}', ''),
  ('BAL-04', 'Ballons bleu', 'Ballons et gonfleurs', 'Bleu', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-04-1.jpg', '{}', ''),
  ('BAL-05', 'Ballons noir · pot', 'Ballons et gonfleurs', 'Noir', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-05-1.jpg', '{}', ''),
  ('BAL-06', 'Ballons lavande · sachet', 'Ballons et gonfleurs', 'Lavande', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-06-1.jpg', '{}', ''),
  ('BAL-07', 'Ballons argenté · sachet', 'Ballons et gonfleurs', 'Argenté', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-07-1.jpg', '{}', ''),
  ('BAL-08', 'Ballons noir · sachet', 'Ballons et gonfleurs', 'Noir', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-08-1.jpg', '{}', ''),
  ('BAL-09', 'Ballons saumon · sachet', 'Ballons et gonfleurs', 'Saumon', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-09-1.jpg', '{}', ''),
  ('BAL-10', 'Ballons mauve · pot', 'Ballons et gonfleurs', 'Mauve', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-10-1.jpg', '{}', ''),
  ('BAL-11', 'Ballons pêche · pot', 'Ballons et gonfleurs', 'Pêche', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-11-1.jpg', '{}', ''),
  ('BAL-12', 'Ballons ivoire · pot', 'Ballons et gonfleurs', 'Ivoire', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-12-1.jpg', '{}', ''),
  ('BAL-13', 'Ballons beige · pot', 'Ballons et gonfleurs', 'Beige', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-13-1.jpg', '{}', ''),
  ('BAL-14', 'Ballons taupe foncé · pot', 'Ballons et gonfleurs', 'Taupe foncé', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-14-1.jpg', '{}', ''),
  ('BAL-15', 'Ballons fuchsia · pot', 'Ballons et gonfleurs', 'Fuchsia', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-15-1.jpg', '{}', ''),
  ('BAL-16', 'Ballons caramel clair · pot', 'Ballons et gonfleurs', 'Caramel clair', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-16-1.jpg', '{}', ''),
  ('BAL-17', 'Ballons crème · pot', 'Ballons et gonfleurs', 'Crème', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-17-1.jpg', '{}', ''),
  ('BAL-18', 'Ballons bleu gris · sachet', 'Ballons et gonfleurs', 'Bleu gris', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-18-1.jpg', '{}', ''),
  ('BAL-19', 'Ballons beige (Tongxuan) · sachet', 'Ballons et gonfleurs', 'Beige (Tongxuan)', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-19-1.jpg', '{}', ''),
  ('BAL-20', 'Ballons bleu ciel (Tong Chao) · sachet', 'Ballons et gonfleurs', 'Bleu ciel (Tong Chao)', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-20-1.jpg', '{}', ''),
  ('BAL-21', 'Ballons terracotta rosé · sachet', 'Ballons et gonfleurs', 'Terracotta rosé', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-21-1.jpg', '{}', ''),
  ('BAL-22', 'Ballons jaune · sachet', 'Ballons et gonfleurs', 'Jaune', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-22-1.jpg', '{}', ''),
  ('BAL-23', 'Ballons bleu moyen · sachet', 'Ballons et gonfleurs', 'Bleu moyen', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-23-1.jpg', '{}', ''),
  ('BAL-24', 'Ballons taupe rosé · sachet', 'Ballons et gonfleurs', 'Taupe rosé', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-24-1.jpg', '{}', ''),
  ('BAL-25', 'Ballons grège (arabesques) · sachet', 'Ballons et gonfleurs', 'Grège (arabesques)', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-25-1.jpg', '{}', ''),
  ('BAL-26', 'Ballons rouge · sachet', 'Ballons et gonfleurs', 'Rouge', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-26-1.jpg', '{}', ''),
  ('BAL-27', 'Ballons beige crème · sachet', 'Ballons et gonfleurs', 'Beige crème', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-27-1.jpg', '{}', ''),
  ('BAL-28', 'Ballons grège (Tong Chao) · sachet', 'Ballons et gonfleurs', 'Grège (Tong Chao)', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-28-1.jpg', '{}', ''),
  ('BAL-29', 'Ballons blanc · sachet', 'Ballons et gonfleurs', 'Blanc', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-29-1.jpg', '{}', ''),
  ('BAL-30', 'Ballons vert pomme · sachet', 'Ballons et gonfleurs', 'Vert pomme', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-30-1.jpg', '{}', ''),
  ('BAL-31', 'Ballons rose vif · sachet', 'Ballons et gonfleurs', 'Rose vif', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-31-1.jpg', '{}', ''),
  ('BAL-32', 'Ballons grège · sachet', 'Ballons et gonfleurs', 'Grège', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-32-1.jpg', '{}', ''),
  ('BAL-33', 'Ballons orange · sachet', 'Ballons et gonfleurs', 'Orange', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-33-1.jpg', '{}', ''),
  ('BAL-34', 'Ballons grège · pot', 'Ballons et gonfleurs', 'Grège', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-34-1.jpg', '{}', ''),
  ('BAL-35', 'Ballons turquoise · pot', 'Ballons et gonfleurs', 'Turquoise', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-35-1.jpg', '{}', ''),
  ('BAL-36', 'Ballons bordeaux · pot', 'Ballons et gonfleurs', 'Bordeaux', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-36-1.jpg', '{}', ''),
  ('BAL-37', 'Ballons corail · pot', 'Ballons et gonfleurs', 'Corail', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-37-1.jpg', '{}', ''),
  ('BAL-38', 'Ballons marron · pot', 'Ballons et gonfleurs', 'Marron', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-38-1.jpg', '{}', ''),
  ('BAL-39', 'Ballons vert foncé · pot', 'Ballons et gonfleurs', 'Vert foncé', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-39-1.jpg', '{}', ''),
  ('BAL-40', 'Ballons noir', 'Ballons et gonfleurs', 'Noir', 'Latex', 100, 'ballon', '/catalogue/inventaire/bal-40-1.jpg', '{}', ''),
  ('BAL-41', 'Ballons à modeler multicolores · sachet', 'Ballons et gonfleurs', 'Multicolore', 'Latex', 1, 'sachet', '/catalogue/inventaire/bal-41-1.jpg', '{}', ''),
  ('BAL-42', 'Ballons à modeler multicolores · pot', 'Ballons et gonfleurs', 'Multicolore', 'Latex', 1, 'pot', '/catalogue/inventaire/bal-42-1.jpg', '{}', '')
) as v(code, name, cat, color, material, qty, unit, p1, p2, note)
where not exists (select 1 from public.stock_items s where upper(s.code) = upper(v.code));

do $$ declare n int; begin
  select count(*) into n from public.stock_items where photo_path like '/catalogue/inventaire/%';
  raise notice 'Articles de l''inventaire du 7 déc présents : % sur 88', n;
end $$;

-- ==================== 20261208000079_fiche_magasinier.sql ====================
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

-- ==================== 20261208000081_pointage_heures_sup_pause.sql ====================
-- BOHEMIA OS : pointage (8 déc)
-- 1. Heures et minutes supplémentaires : on compte l'heure RÉELLE d'arrivée et de départ.
--    Heures sup. = temps travaillé avant l'heure de début prévue + après l'heure de fin prévue (ex. départ 19h10 = 1 h 10).
--    Jour sans horaire prévu (dimanche…) : tout le temps travaillé compte en heures sup.
-- 2. Pause flexible : l'employé peut la couper (ex. 30 min puis 30 min), à l'heure qu'il veut dans la plage autorisée,
--    sans dépasser 1 h au total par jour.

-- Minutes de pause déjà prises aujourd'hui (pause en cours comprise)
create or replace function public.pause_minutes_taken(p_employee uuid, p_date date)
returns int language plpgsql stable security definer set search_path = public as $$
declare p record; v_open timestamptz; v_total numeric := 0;
begin
  for p in select kind, punched_at, motif from public.time_punches
           where employee_id = p_employee and work_date = p_date and not voided order by punched_at loop
    if p.kind = 'sortie' and p.motif = 'pause' then v_open := p.punched_at;
    elsif v_open is not null and p.kind in ('retour', 'depart', 'arrivee') then
      v_total := v_total + extract(epoch from (p.punched_at - v_open)) / 60; v_open := null;
    end if;
  end loop;
  if v_open is not null then v_total := v_total + extract(epoch from (now() - v_open)) / 60; end if;
  return ceil(v_total)::int;
end $$;
revoke execute on function public.pause_minutes_taken(uuid, date) from public, anon;
grant execute on function public.pause_minutes_taken(uuid, date) to authenticated, service_role;

create or replace function public.recompute_attendance_day(p_employee uuid, p_date date)
returns void language plpgsql security definer set search_path = public as $$
declare
  sh record;
  p record;
  v_first timestamptz;
  v_last_out timestamptz;
  v_last_kind public.punch_kind;
  v_open timestamptz;
  v_worked int := 0;
  v_late int := 0;
  v_sched_start timestamptz;
  v_sched_minutes int := 0;
  v_status public.day_status;
  v_existing public.attendance_days;
  v_over int := 0;
  v_s timestamptz;
  v_e timestamptz;
begin
  select * into sh from public.scheduled_hours(p_employee, p_date);
  if sh.start_t is not null then
    v_s := (p_date + sh.start_t) at time zone 'Africa/Casablanca';
    v_e := (p_date + sh.end_t) at time zone 'Africa/Casablanca';
  end if;
  select * into v_existing from public.attendance_days where employee_id = p_employee and work_date = p_date;

  for p in
    select kind, punched_at, motif from public.time_punches
    where employee_id = p_employee and work_date = p_date and not voided
    order by punched_at
  loop
    if p.kind in ('arrivee', 'retour') then
      if v_first is null then v_first := p.punched_at; end if;
      if v_open is null then v_open := p.punched_at; end if;
    elsif p.kind = 'sortie' and coalesce(p.motif, 'pause') <> 'pause' and v_open is not null then
      -- sortie pour le travail (achat, déplacement, visite client…) : le temps dehors compte, on ne ferme pas
      null;
    elsif p.kind in ('sortie', 'depart') and v_open is not null then
      v_worked := v_worked + floor(extract(epoch from (p.punched_at - v_open)) / 60)::int;
      -- heures sup. = temps travaillé avant le début ou après la fin prévue (jour sans horaire : tout compte)
      if v_s is null then
        v_over := v_over + floor(extract(epoch from (p.punched_at - v_open)) / 60)::int;
      else
        v_over := v_over
          + floor(greatest(0, extract(epoch from (least(p.punched_at, v_s) - v_open))) / 60)::int
          + floor(greatest(0, extract(epoch from (p.punched_at - greatest(v_open, v_e)))) / 60)::int;
      end if;
      v_open := null;
      if p.kind = 'depart' then v_last_out := p.punched_at; end if;
    end if;
    v_last_kind := p.kind;
  end loop;

  -- aucun pointage valide : on supprime la synthèse sauf statut manuel
  if v_first is null then
    if v_existing.manual_status then
      update public.attendance_days set first_in = null, last_out = null, worked_minutes = 0,
        late_minutes = 0, overtime_minutes = 0, updated_at = now()
      where employee_id = p_employee and work_date = p_date;
    else
      delete from public.attendance_days where employee_id = p_employee and work_date = p_date;
    end if;
    return;
  end if;

  if sh.start_t is not null then
    v_sched_start := (p_date + sh.start_t) at time zone 'Africa/Casablanca';
    v_late := greatest(0, floor(extract(epoch from (v_first - v_sched_start)) / 60)::int);
    if v_late <= coalesce(sh.grace, 0) then v_late := 0; end if;
    v_sched_minutes := floor(extract(epoch from (sh.end_t - sh.start_t)) / 60)::int
      - case when extract(epoch from (sh.end_t - sh.start_t)) > 6 * 3600 then coalesce((select break_minutes from public.work_schedules where is_default limit 1), 60) else 0 end;
  end if;

  v_status := case
    when v_last_kind = 'depart' then 'journee_terminee'
    when v_last_kind = 'sortie' then 'sortie_autorisee'
    when v_late > 0 then 'en_retard'
    else 'a_l_heure'
  end;

  insert into public.attendance_days as a (employee_id, work_date, scheduled_start, scheduled_end, first_in, last_out,
    status, late_minutes, worked_minutes, overtime_minutes, updated_at)
  values (p_employee, p_date, sh.start_t, sh.end_t, v_first, v_last_out, v_status, v_late, v_worked,
    v_over, now())
  on conflict (employee_id, work_date) do update set
    scheduled_start = excluded.scheduled_start,
    scheduled_end = excluded.scheduled_end,
    first_in = excluded.first_in,
    last_out = excluded.last_out,
    status = case when a.manual_status then a.status else excluded.status end,
    late_minutes = excluded.late_minutes,
    worked_minutes = excluded.worked_minutes,
    overtime_minutes = excluded.overtime_minutes,
    updated_at = now();
end $$;

create or replace function public.kiosk_punch(p_token text, p_employee uuid, p_pin text, p_kind public.punch_kind, p_ip text default null,
  p_motif text default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_kiosk public.kiosk_devices;
  v_pin public.employee_pins;
  v_last public.punch_kind;
  v_today date := public.local_today();
  v_now timestamptz := now();
  v_day public.attendance_days;
  v_emp public.employees;
  v_local time := (now() at time zone 'Africa/Casablanca')::time;
  v_ws public.work_schedules;
  v_ips text[];
begin
  select * into v_kiosk from public.kiosk_devices
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and is_active;
  if v_kiosk.id is null then
    return jsonb_build_object('ok', false, 'error', 'Ce poste n''est pas autorisé pour le pointage.');
  end if;
  if v_kiosk.allowed_ip is not null and coalesce(p_ip, '') <> v_kiosk.allowed_ip then
    return jsonb_build_object('ok', false, 'error', 'Pointage refusé : réseau non autorisé.');
  end if;
  -- Wifi du bureau obligatoire
  select office_ips into v_ips from public.company_settings limit 1;
  if coalesce(array_length(v_ips, 1), 0) > 0 and not (coalesce(p_ip, '') = any (v_ips)) then
    return jsonb_build_object('ok', false, 'error', 'Pointage refusé : connectez-vous au wifi du bureau.');
  end if;
  -- Un ordinateur = une seule personne
  if v_kiosk.employee_id is not null and v_kiosk.employee_id <> p_employee then
    return jsonb_build_object('ok', false, 'error', 'Cet ordinateur est celui de ' ||
      coalesce((select first_name from public.employees where id = v_kiosk.employee_id), 'un collègue') || '. Pointez sur votre ordinateur.');
  end if;
  if exists (select 1 from public.kiosk_devices k where k.employee_id = p_employee and k.is_active and k.id <> v_kiosk.id) then
    return jsonb_build_object('ok', false, 'error', 'Pointez depuis votre ordinateur habituel.');
  end if;

  select * into v_emp from public.employees where id = p_employee and status = 'actif';
  if v_emp.id is null then
    return jsonb_build_object('ok', false, 'error', 'Employé introuvable ou inactif.');
  end if;

  select * into v_pin from public.employee_pins where employee_id = p_employee for update;
  if v_pin.employee_id is null then
    return jsonb_build_object('ok', false, 'error', 'Aucun code PIN défini. Contactez la direction.');
  end if;
  if v_pin.locked_until is not null and v_pin.locked_until > v_now then
    return jsonb_build_object('ok', false, 'error', 'Trop de tentatives. Réessayez dans quelques minutes.');
  end if;
  if extensions.crypt(p_pin, v_pin.pin_hash) <> v_pin.pin_hash then
    update public.employee_pins set
      failed_attempts = failed_attempts + 1,
      locked_until = case when failed_attempts + 1 >= 5 then v_now + interval '5 minutes' else null end
    where employee_id = p_employee;
    return jsonb_build_object('ok', false, 'error', 'Code PIN incorrect.');
  end if;
  update public.employee_pins set failed_attempts = 0, locked_until = null where employee_id = p_employee;
  if v_kiosk.employee_id is null then
    update public.kiosk_devices set employee_id = p_employee where id = v_kiosk.id;
  end if;

  select kind into v_last from public.time_punches
  where employee_id = p_employee and work_date = v_today and not voided
  order by punched_at desc limit 1;

  if p_kind = 'arrivee' and v_last is not null then
    return jsonb_build_object('ok', false, 'error', 'Arrivée déjà enregistrée aujourd''hui.');
  elsif p_kind = 'sortie' and (v_last is null or v_last not in ('arrivee', 'retour')) then
    return jsonb_build_object('ok', false, 'error', 'Vous devez être présent pour déclarer une sortie.');
  elsif p_kind = 'retour' and (v_last is distinct from 'sortie') then
    return jsonb_build_object('ok', false, 'error', 'Aucune sortie en cours.');
  elsif p_kind = 'depart' and (v_last is null or v_last not in ('arrivee', 'retour')) then
    return jsonb_build_object('ok', false, 'error', case when v_last = 'depart' then 'Départ déjà enregistré.' when v_last = 'sortie' then 'Pointez votre retour avant le départ.' else 'Aucune arrivée enregistrée aujourd''hui.' end);
  end if;

  -- Sortie : motif obligatoire ; la pause (1 h) se prend seulement dans la plage autorisée (ni en début ni en fin de journée)
  if p_kind = 'sortie' then
    if p_motif is null or p_motif not in ('pause', 'achat', 'deplacement', 'visite_client', 'autre') then
      return jsonb_build_object('ok', false, 'error', 'Choisissez le motif de la sortie.');
    end if;
    if p_motif = 'pause' then
      select * into v_ws from public.work_schedules where is_default limit 1;
      if v_local < coalesce(v_ws.break_from, '11:00'::time) or v_local > coalesce(v_ws.break_to, '15:00'::time) then
        return jsonb_build_object('ok', false, 'error', format('La pause se prend entre %s et %s.',
          to_char(coalesce(v_ws.break_from, '11:00'::time), 'HH24"h"MI'), to_char(coalesce(v_ws.break_to, '15:00'::time), 'HH24"h"MI')));
      end if;
      -- La pause peut être coupée (ex. 30 min + 30 min) : refusée seulement si tout le temps de pause est déjà pris
      if public.pause_minutes_taken(p_employee, v_today) >= coalesce(v_ws.break_minutes, 60) then
        return jsonb_build_object('ok', false, 'error', format('Pause déjà prise aujourd''hui (%s min au total).', coalesce(v_ws.break_minutes, 60)));
      end if;
    end if;
  end if;

  insert into public.time_punches (employee_id, work_date, kind, punched_at, source, kiosk_id, motif, note)
  values (p_employee, v_today, p_kind, v_now, 'kiosque', v_kiosk.id,
    case when p_kind = 'sortie' then p_motif end, case when p_kind = 'sortie' then nullif(trim(left(p_note, 200)), '') end);

  perform public.recompute_attendance_day(p_employee, v_today);
  select * into v_day from public.attendance_days where employee_id = p_employee and work_date = v_today;

  return jsonb_build_object(
    'ok', true,
    'employee', trim(v_emp.first_name || ' ' || v_emp.last_name),
    'kind', p_kind,
    'at', v_now,
    'status', v_day.status,
    'late_minutes', v_day.late_minutes,
    'worked_minutes', v_day.worked_minutes,
    'overtime_minutes', v_day.overtime_minutes,
    'pause_left', greatest(0, coalesce((select break_minutes from public.work_schedules where is_default limit 1), 60) - public.pause_minutes_taken(p_employee, v_today))
  );
end $$;
revoke execute on function public.kiosk_punch(text, uuid, text, public.punch_kind, text, text, text) from public, anon, authenticated;
grant execute on function public.kiosk_punch(text, uuid, text, public.punch_kind, text, text, text) to service_role;

create or replace function public.self_punch(p_employee uuid, p_kind public.punch_kind, p_ip text, p_motif text default null)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_last public.punch_kind;
  v_today date := public.local_today();
  v_now timestamptz := now();
  v_day public.attendance_days;
  v_emp public.employees;
  v_local time := (now() at time zone 'Africa/Casablanca')::time;
  v_ws public.work_schedules;
  v_ips text[];
begin
  select * into v_emp from public.employees where id = p_employee and status = 'actif';
  if v_emp.id is null then return jsonb_build_object('ok', false, 'error', 'Compte inactif.'); end if;

  -- Wifi du bureau obligatoire (si aucune adresse n'est enregistrée, le téléphone ne peut pas pointer)
  select office_ips into v_ips from public.company_settings limit 1;
  if coalesce(array_length(v_ips, 1), 0) = 0 then
    return jsonb_build_object('ok', false, 'error', 'Le wifi du bureau n''est pas encore enregistré. Pointez sur l''ordinateur du bureau.');
  end if;
  if not (coalesce(p_ip, '') = any (v_ips)) then
    return jsonb_build_object('ok', false, 'error', 'Connectez-vous au wifi du bureau pour pointer.');
  end if;

  select kind into v_last from public.time_punches
  where employee_id = p_employee and work_date = v_today and not voided
  order by punched_at desc limit 1;

  if p_kind = 'arrivee' and v_last is not null then
    return jsonb_build_object('ok', false, 'error', 'Arrivée déjà enregistrée aujourd''hui.');
  elsif p_kind = 'sortie' and (v_last is null or v_last not in ('arrivee', 'retour')) then
    return jsonb_build_object('ok', false, 'error', 'Vous devez être présent pour déclarer une sortie.');
  elsif p_kind = 'retour' and (v_last is distinct from 'sortie') then
    return jsonb_build_object('ok', false, 'error', 'Aucune sortie en cours.');
  elsif p_kind = 'depart' and (v_last is null or v_last not in ('arrivee', 'retour')) then
    return jsonb_build_object('ok', false, 'error', case when v_last = 'depart' then 'Départ déjà enregistré.' when v_last = 'sortie' then 'Pointez votre retour avant le départ.' else 'Aucune arrivée enregistrée aujourd''hui.' end);
  end if;

  if p_kind = 'sortie' then
    if p_motif is null or p_motif not in ('pause', 'achat', 'deplacement', 'visite_client', 'autre') then
      return jsonb_build_object('ok', false, 'error', 'Choisissez le motif de la sortie.');
    end if;
    if p_motif = 'pause' then
      select * into v_ws from public.work_schedules where is_default limit 1;
      if v_local < coalesce(v_ws.break_from, '11:00'::time) or v_local > coalesce(v_ws.break_to, '15:00'::time) then
        return jsonb_build_object('ok', false, 'error', format('La pause se prend entre %s et %s.',
          to_char(coalesce(v_ws.break_from, '11:00'::time), 'HH24"h"MI'), to_char(coalesce(v_ws.break_to, '15:00'::time), 'HH24"h"MI')));
      end if;
      -- La pause peut être coupée (ex. 30 min + 30 min) : refusée seulement si tout le temps de pause est déjà pris
      if public.pause_minutes_taken(p_employee, v_today) >= coalesce(v_ws.break_minutes, 60) then
        return jsonb_build_object('ok', false, 'error', format('Pause déjà prise aujourd''hui (%s min au total).', coalesce(v_ws.break_minutes, 60)));
      end if;
    end if;
  end if;

  insert into public.time_punches (employee_id, work_date, kind, punched_at, source, motif)
  values (p_employee, v_today, p_kind, v_now, 'telephone', case when p_kind = 'sortie' then p_motif end);

  perform public.recompute_attendance_day(p_employee, v_today);
  select * into v_day from public.attendance_days where employee_id = p_employee and work_date = v_today;
  return jsonb_build_object('ok', true, 'kind', p_kind, 'at', v_now, 'status', v_day.status, 'late_minutes', v_day.late_minutes,
    'pause_left', greatest(0, coalesce((select break_minutes from public.work_schedules where is_default limit 1), 60) - public.pause_minutes_taken(p_employee, v_today)));
end $$;
-- Appelée uniquement par le serveur (qui lit l'adresse réseau et l'employé connecté)
revoke execute on function public.self_punch(uuid, public.punch_kind, text, text) from public, anon, authenticated;
grant execute on function public.self_punch(uuid, public.punch_kind, text, text) to service_role;

-- Recalcul des journées déjà enregistrées (heures sup. selon la nouvelle règle)
do $$ declare r record; begin
  for r in select employee_id, work_date from public.attendance_days where work_date >= date '2026-11-01' loop
    perform public.recompute_attendance_day(r.employee_id, r.work_date);
  end loop;
end $$;

-- ==================== 20261208000082_wifi_demande.sql ====================
-- BOHEMIA OS : un employé au bureau dont le wifi n'est pas reconnu peut demander l'ajout de ce wifi (8 déc).
-- La propriétaire accepte d'un geste (depuis son téléphone, n'importe où) : le réseau est ajouté à office_ips.
create table if not exists public.wifi_requests (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees (id) on delete cascade,
  network text not null,
  status text not null default 'en_attente' check (status in ('en_attente', 'acceptee', 'refusee')),
  created_at timestamptz not null default now(),
  decided_by uuid references public.employees (id) on delete set null,
  decided_at timestamptz
);
create unique index if not exists wifi_requests_pending on public.wifi_requests (network) where status = 'en_attente';
alter table public.wifi_requests enable row level security;
drop policy if exists wifi_requests_read on public.wifi_requests;
create policy wifi_requests_read on public.wifi_requests for select to authenticated
  using ((select public.has_perm('settings.manage')) or employee_id = (select public.current_employee_id()));

-- Appelée par le serveur seulement (qui lit l'adresse réseau réelle et l'employé connecté)
create or replace function public.wifi_request(p_employee uuid, p_network text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_name text; v_to uuid; v_id uuid;
begin
  if coalesce(trim(p_network), '') = '' then return jsonb_build_object('ok', false, 'error', 'Adresse introuvable. Réessayez.'); end if;
  if exists (select 1 from public.company_settings where p_network = any (office_ips)) then
    return jsonb_build_object('ok', true, 'already', true);
  end if;
  select trim(first_name || ' ' || coalesce(last_name, '')) into v_name from public.employees where id = p_employee and status = 'actif';
  if v_name is null then return jsonb_build_object('ok', false, 'error', 'Compte inactif.'); end if;
  insert into public.wifi_requests (employee_id, network) values (p_employee, p_network)
  on conflict (network) where status = 'en_attente' do update set created_at = now()
  returning id into v_id;
  for v_to in
    select distinct x from (
      select employee_id as x from public.finance_owner
      union select e.id from public.employees e where e.status = 'actif' and e.role = 'admin'
    ) t join public.employees e2 on e2.id = t.x and e2.status = 'actif'
  loop
    perform public.notify(v_to, 'wifi_demande', format('📶 %s demande d''ajouter le wifi du bureau', v_name),
      'Touchez pour accepter (si la personne est bien au bureau).', '/parametres/kiosques', 'wifi-' || v_id);
  end loop;
  return jsonb_build_object('ok', true);
end $$;
revoke execute on function public.wifi_request(uuid, text) from public, anon, authenticated;
grant execute on function public.wifi_request(uuid, text) to service_role;

create or replace function public.wifi_decide(p_id uuid, p_ok boolean)
returns void language plpgsql security definer set search_path = public as $$
declare r public.wifi_requests;
begin
  if not public.has_perm('settings.manage') then raise exception 'Permission refusée'; end if;
  select * into r from public.wifi_requests where id = p_id for update;
  if r.id is null or r.status <> 'en_attente' then return; end if;
  update public.wifi_requests set status = case when p_ok then 'acceptee' else 'refusee' end,
    decided_by = public.current_employee_id(), decided_at = now() where id = p_id;
  if p_ok then
    update public.company_settings set office_ips = array(select distinct unnest(office_ips || array[r.network])) where true;
    perform public.notify(r.employee_id, 'wifi_demande', '📶 Wifi du bureau ajouté : vous pouvez pointer', null, '/semaine', 'wifi-ok-' || r.id);
  end if;
end $$;
revoke execute on function public.wifi_decide(uuid, boolean) from public, anon;
grant execute on function public.wifi_decide(uuid, boolean) to authenticated;

-- ==================== 20261208000090_factures_achat_rapprochement.sql ====================
-- =====================================================================
-- Factures d'achat : rapprochement bancaire (8 déc)
-- - reconcile : banque | cash | a_completer (payé, facture à recevoir) | releve_attente | a_verifier
-- - bank_date / bank_label : le mouvement du relevé qui correspond
-- =====================================================================
alter table public.expenses add column if not exists reconcile text
  check (reconcile is null or reconcile in ('banque', 'cash', 'a_completer', 'releve_attente', 'a_verifier'));
alter table public.expenses add column if not exists bank_date date;
alter table public.expenses add column if not exists bank_label text;
create index if not exists expenses_reconcile_idx on public.expenses (reconcile);

-- ==================== 20261208000100_achats_reste_tva_cash.sql ====================
-- Awane 0002 et Magy Print F-2026-0386 : HT viré, reste (TVA) payé en cash (confirmé le 8 déc).
update public.expenses
set reconcile = 'banque',
    notes = 'HT viré par banque + TVA payée en CASH (confirmé 8 déc).'
where legacy_id in ('rappro-03592594d6398376', 'rappro-dca1deebd5cf3780');

-- ==================== 20261208000101_factures_vente_virements_encaissees.sql ====================
-- Factures de vente FV-… déjà payées par virement (confirmé par la propriétaire le 8 déc) :
-- on les marque encaissées et on les relie au virement reçu du relevé quand on le trouve.
do $$
declare
  i record;
  b record;
  v_lines numeric;
  n_paid int := 0;
  n_linked int := 0;
  n_dup int := 0;
begin
  -- Doublons : FV-2026-001 et FV-2026-001-G (même client, même montant) -> on garde la « -G », l'autre est annulée (réversible)
  update public.invoices a set status = 'annulee', notes = trim(coalesce(a.notes, '') || ' Doublon de ' || g.number || ' (annulée le 8 déc).')
  from public.invoices g
  where g.number = a.number || '-G' and a.status <> 'annulee' and g.status <> 'annulee'
    and g.client_id is not distinct from a.client_id and g.total_mad = a.total_mad;
  get diagnostics n_dup = row_count;
  raise notice 'doublons annules : %', n_dup;
  for i in
    select * from public.invoices
    where number like 'FV-%' and status in ('emise', 'partielle') and total_mad > 0
    order by issue_date, number
  loop
    -- virement reçu correspondant : même montant, pas encore relié, client identique de préférence, date la plus proche
    select bl.* into b from public.bank_lines bl
    where bl.credit = i.total_mad and bl.invoice_id is null and bl.credit > 0
    order by (bl.client_id is not distinct from i.client_id) desc, (bl.category = 'vente') desc, abs(bl.op_date - i.issue_date)
    limit 1;

    select coalesce(sum(round(qty * unit_price, 2)), 0) into v_lines from public.invoice_lines where invoice_id = i.id;

    if v_lines > 0 and abs(v_lines + round(v_lines * i.vat_rate / 100, 2) - i.total_mad) < 0.05 then
      -- facture avec lignes : un vrai paiement (le total se recalcule à l'identique)
      insert into public.payments (invoice_id, event_id, amount_mad, paid_on, method, reference, note)
      values (i.id, i.event_id, i.total_mad - i.paid_mad, coalesce(b.op_date, i.issue_date), 'Virement',
              case when b.id is not null then 'Relevé bancaire' end, 'Payée par virement (rapprochement 8 déc)');
    else
      -- facture sans lignes : on marque payée sans toucher au total
      update public.invoices set paid_mad = total_mad, status = 'payee' where id = i.id;
    end if;
    n_paid := n_paid + 1;

    if b.id is not null then
      update public.bank_lines set invoice_id = i.id, client_id = coalesce(client_id, i.client_id), category = coalesce(category, 'vente') where id = b.id;
      n_linked := n_linked + 1;
    end if;
  end loop;
  raise notice 'factures FV marquees payees : %, reliees a un virement : %', n_paid, n_linked;
end $$;

-- ==================== 20261209000083_magasiniers_acces.sql ====================
-- Magasiniers : accès à la page « Magasin » (événements + matériel en grand, Valider le chargement, Installé).
-- 1) Profil de Mohamed Serbati (magasinier) s'il n'existe pas encore (reprend la PR 22).
insert into public.employees (first_name, last_name, job_title, department_id, role, schedule_id, status)
select 'Mohamed', 'Serbati', 'Magasinier',
  (select id from public.departments where code = 'DEP' limit 1), 'employee',
  (select schedule_id from public.employees where first_name ilike 'ayman%' and schedule_id is not null limit 1), 'actif'
where not exists (select 1 from public.employees where last_name ilike 'serbati%' or first_name ilike '%serbati%');

-- 2) Les deux Mohamed (et tout magasinier) : accès dépôt (stock.move) = voir les événements avec leur matériel,
--    valider le chargement, marquer « Installé ». Aucun montant n'est affiché sur ces pages.
insert into public.employee_permissions (employee_id, permission, granted)
select e.id, 'stock.move', true
from public.employees e
where e.status = 'actif'
  and (e.first_name ilike 'moham%' or e.job_title ilike '%magasin%')
  and exists (select 1 from public.permissions where key = 'stock.move')
on conflict (employee_id, permission) do update set granted = true;

-- 3) Pour la propriétaire : qui a reçu l'accès, et s'il a déjà un compte de connexion.
insert into public.notifications (recipient_id, kind, title, body, link, dedupe_key)
select o.employee_id, 'info', '📦 Accès Magasin donné',
  (select string_agg(e.first_name || coalesce(' ' || e.last_name, '') || ' ('
     || case when e.user_id is null then 'pas encore de compte : Équipe → sa fiche → Créer l''accès' else 'compte OK' end || ')', ' ; ')
   from public.employees e where e.status = 'actif' and (e.first_name ilike 'moham%' or e.job_title ilike '%magasin%')),
  '/equipe', 'acces-magasin-9dec'
from public.finance_owner o
on conflict do nothing;

-- ==================== 20261209000084_table_en_s.sql ====================
-- Table en S blanche : 4 demi-tables, 2 demi-tables = 1 table en S → 2 tables (catégorie Tables & mobilier).
insert into public.stock_items (code, name, category_id, color, material, qty_good, unit, photo_path, photo_paths, notes)
select 'TAB-33', 'Table en S blanche (2 demi-tables)',
  (select id from public.stock_categories where name = 'Tables & mobilier' limit 1),
  'Blanc', 'Bois laqué', 2, 'table', '/catalogue/materiel/tab-33-1.jpg', '{/catalogue/materiel/tab-33-2.jpg}',
  '4 demi-tables en tout : 2 demi-tables forment 1 table en S.'
where not exists (select 1 from public.stock_items where upper(code) = 'TAB-33');

-- ==================== 20261209000085_retour_meme_soir.sql ====================
-- « Le matériel revient le soir même » : le matériel d'un événement est libre pour un événement du lendemain.
alter table public.events add column if not exists retour_meme_soir boolean not null default false;

-- Créneau : sans démontage saisi, un retour le soir même finit le jour de l'événement (sinon le lendemain).
create or replace function public.event_span(p_event uuid, out d_from date, out d_to date)
language sql stable security definer set search_path = public as $$
  select least(coalesce((load_at at time zone 'Africa/Casablanca')::date, event_date - 1),
               coalesce((delivery_at at time zone 'Africa/Casablanca')::date, event_date - 1)),
         coalesce((teardown_at at time zone 'Africa/Casablanca')::date, case when retour_meme_soir then event_date else event_date + 1 end)
  from public.events where id = p_event
$$;

-- Deux événements se chevauchent… sauf si le premier rentre le soir même et que le second commence ce jour-là (la veille de sa date).
create or replace function public.events_overlap(a uuid, b uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select sa.d_from <= sb.d_to and sa.d_to >= sb.d_from
     and not (ea.retour_meme_soir and sa.d_to = sb.d_from and ea.event_date < eb.event_date)
     and not (eb.retour_meme_soir and sb.d_to = sa.d_from and eb.event_date < ea.event_date)
  from public.events ea, public.events eb, public.event_span(a) sa, public.event_span(b) sb
  where ea.id = a and eb.id = b
$$;
revoke execute on function public.events_overlap(uuid, uuid) from public, anon;
grant execute on function public.events_overlap(uuid, uuid) to authenticated;

create or replace function public.stock_available(p_item uuid, p_event uuid)
returns int language sql stable security definer set search_path = public as $$
  select greatest(0, i.qty_good - coalesce((
    select sum(ei.qty) from public.event_items ei
    join public.events e on e.id = ei.event_id
    where ei.item_id = p_item and ei.event_id <> p_event and ei.status <> 'retourne' and e.status <> 'annule'
      and public.events_overlap(e.id, p_event)
  ), 0))::int
  from public.stock_items i where i.id = p_item
$$;

-- Cas urgent (9 déc) : l'événement du 12 déc à Marrakech rentre le soir même → stands libres pour le 13.
update public.events set retour_meme_soir = true
where event_date = '2026-12-12' and status <> 'annule'
  and (coalesce(address, '') ilike '%marrak%' or coalesce(name, '') ilike '%marrak%');

insert into public.notifications (recipient_id, kind, title, body, link, dedupe_key)
select o.employee_id, 'info', '🌙 Retour le soir même',
  coalesce((select 'Marqué « retour le soir même » : ' || string_agg(e.name, ', ') || '. Son matériel est libre pour le 13.'
            from public.events e where e.event_date = '2026-12-12' and e.retour_meme_soir),
           'Aucun événement du 12 déc à Marrakech trouvé : ouvrez son Matériel et touchez « 🌙 Le matériel revient le soir même ».'),
  '/semaine', 'retour-meme-soir-12dec'
from public.finance_owner o
on conflict do nothing;

-- ==================== 20261209000086_stands_table_palette.sql ====================
-- 9 déc (photos de la propriétaire) : table basse palette bois (×4) et comptoirs de stand.
insert into public.stock_items (code, name, category_id, color, material, dimensions, qty_good, unit, photo_path, photo_paths, notes)
select v.code, v.name, (select id from public.stock_categories c where c.name = v.cat limit 1),
       v.color, v.material, nullif(v.dims, ''), v.qty, 'pièce', v.p1, v.p2::text[], nullif(v.note, '')
from (values
  ('TAB-34', 'Table basse palette bois', 'Tables & mobilier', 'Bois naturel', 'Bois', '160 × 80 cm, hauteur 22 cm', 4, '/catalogue/materiel/tab-34-1.jpg', '{}', ''),
  ('STA-09', 'Comptoir cannelé blanc · rond marron, 6 trous', 'Stands', 'Blanc, rond marron', 'Bois', '', 1, '/catalogue/materiel/sta-09-1.jpg', '{}', ''),
  ('STA-10', 'Comptoir cannelé blanc « Hot Dog »', 'Stands', 'Blanc', 'Bois', '', 1, '/catalogue/materiel/sta-10-1.jpg', '{}', ''),
  ('STA-11', 'Comptoir cannelé blanc · 6 trous', 'Stands', 'Blanc', 'Bois', '', 1, '/catalogue/materiel/sta-11-1.jpg', '{}', ''),
  ('STA-12', 'Comptoir cannelé « Crêpes » · plateau bois', 'Stands', 'Blanc, plateau bois', 'Bois', '', 1, '/catalogue/materiel/sta-12-1.jpg', '{}', 'Plateau bois avec trou rond et 6 trous'),
  ('STA-13', 'Comptoir blanc à panneau · 5 trous', 'Stands', 'Blanc', 'Bois', '', 1, '/catalogue/materiel/sta-13-1.jpg', '{}', ''),
  ('STA-14', 'Comptoir blanc à panneau (simple)', 'Stands', 'Blanc', 'Bois', '', 2, '/catalogue/materiel/sta-14-1.jpg', '{/catalogue/materiel/sta-14-2.jpg}', ''),
  ('STA-15', 'Comptoir blanc à panneau · façade grille', 'Stands', 'Blanc', 'Bois', '', 1, '/catalogue/materiel/sta-15-1.jpg', '{}', ''),
  ('STA-16', 'Stand bonbons mural « Sweets & Chips » (9 cases)', 'Stands', 'Blanc, lettres pastel', 'Bois', '', 1, '/catalogue/materiel/sta-16-1.jpg', '{}', '')
) as v(code, name, cat, color, material, dims, qty, p1, p2, note)
where not exists (select 1 from public.stock_items s where upper(s.code) = upper(v.code));

-- ==================== 20261209000087_etagere_echelle.sql ====================
-- 9 déc (photo de la propriétaire) : étagère échelle blanche 4 plateaux, rangée avec les chevalets (Décoration).
insert into public.stock_items (code, name, category_id, color, material, dimensions, qty_good, unit, photo_path, photo_paths, notes)
select 'DEC-20', 'Étagère échelle blanche (4 plateaux)',
       (select id from public.stock_categories c where c.name = 'Décoration' limit 1),
       'Blanc', 'Bois', null, 1, 'pièce', '/catalogue/materiel/dec-20-1.jpg', '{}'::text[], 'Présentoir pour boîtes, bonbons, cadeaux'
where not exists (select 1 from public.stock_items s where upper(s.code) = 'DEC-20');

-- ==================== 20261209000088_pointage_annuler_erreur.sql ====================
-- 9 déc : l'employé qui se trompe de bouton (ex. « Sortie » au lieu de « Pause ») peut annuler
-- son DERNIER pointage du jour, seulement dans les 5 minutes. Après, seule la direction corrige.
-- Le pointage n'est jamais effacé : il est marqué annulé et tracé dans attendance_corrections.

create or replace function public.punch_undo(p_employee uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_p public.time_punches;
begin
  select * into v_p from public.time_punches
  where employee_id = p_employee and work_date = public.local_today() and not voided
  order by punched_at desc limit 1;
  if v_p.id is null then
    return jsonb_build_object('ok', false, 'error', 'Aucun pointage à annuler aujourd''hui.');
  end if;
  if v_p.source = 'correction' then
    return jsonb_build_object('ok', false, 'error', 'Ce pointage a été corrigé par la direction : demandez-lui.');
  end if;
  if v_p.created_at < now() - interval '5 minutes' then
    return jsonb_build_object('ok', false, 'error', 'Plus de 5 minutes : demandez à la direction de corriger.');
  end if;
  update public.time_punches set voided = true where id = v_p.id;
  insert into public.attendance_corrections (employee_id, work_date, punch_id, action, old_value, new_value, reason, corrected_by)
  values (p_employee, v_p.work_date, v_p.id, 'annulation',
    jsonb_build_object('kind', v_p.kind, 'at', v_p.punched_at, 'motif', v_p.motif), null,
    'Annulé par l''employé (erreur de bouton)', p_employee);
  perform public.recompute_attendance_day(p_employee, v_p.work_date);
  return jsonb_build_object('ok', true, 'kind', v_p.kind,
    'last_kind', (select kind from public.time_punches where employee_id = p_employee and work_date = v_p.work_date and not voided order by punched_at desc limit 1));
end $$;
revoke execute on function public.punch_undo(uuid) from public, anon, authenticated;
grant execute on function public.punch_undo(uuid) to service_role;

-- Kiosque : même annulation, avec le code PIN et sur le poste autorisé.
create or replace function public.kiosk_undo(p_token text, p_employee uuid, p_pin text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_kiosk public.kiosk_devices;
  v_pin public.employee_pins;
begin
  select * into v_kiosk from public.kiosk_devices
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and is_active;
  if v_kiosk.id is null then
    return jsonb_build_object('ok', false, 'error', 'Ce poste n''est pas autorisé pour le pointage.');
  end if;
  if v_kiosk.employee_id is not null and v_kiosk.employee_id <> p_employee then
    return jsonb_build_object('ok', false, 'error', 'Cet ordinateur n''est pas le vôtre.');
  end if;
  select * into v_pin from public.employee_pins where employee_id = p_employee for update;
  if v_pin.employee_id is null then
    return jsonb_build_object('ok', false, 'error', 'Aucun code PIN défini.');
  end if;
  if v_pin.locked_until is not null and v_pin.locked_until > now() then
    return jsonb_build_object('ok', false, 'error', 'Trop de tentatives. Réessayez dans quelques minutes.');
  end if;
  if extensions.crypt(p_pin, v_pin.pin_hash) <> v_pin.pin_hash then
    update public.employee_pins set
      failed_attempts = failed_attempts + 1,
      locked_until = case when failed_attempts + 1 >= 5 then now() + interval '5 minutes' else null end
    where employee_id = p_employee;
    return jsonb_build_object('ok', false, 'error', 'Code PIN incorrect.');
  end if;
  update public.employee_pins set failed_attempts = 0, locked_until = null where employee_id = p_employee;
  return public.punch_undo(p_employee);
end $$;
revoke execute on function public.kiosk_undo(text, uuid, text) from public, anon, authenticated;
grant execute on function public.kiosk_undo(text, uuid, text) to service_role;

-- ==================== 20261209000089_socles_cylindriques.sql ====================
-- 9 déc (inventaire de la propriétaire) : les socles cylindriques blancs remplacent l'ancien « Cylindre blanc » (TAB-14).
-- TAB-14 n'est pas effacé (il peut être sur d'anciens événements) : il est retiré de la liste (is_active = false).
update public.stock_items set is_active = false, updated_at = now() where upper(code) = 'TAB-14';

insert into public.stock_items (code, name, category_id, color, material, dimensions, qty_good, unit, photo_path, photo_paths, notes)
select v.code, v.name, (select id from public.stock_categories c where c.name = 'Tables & mobilier' limit 1),
       'Blanc', 'Bois', v.dims, v.qty, 'pièce', v.p1, '{}'::text[], null
from (values
  ('TAB-35', 'Socle cylindrique blanc 40-41 × 78 cm', '40-41 × 78 cm', 2, '/catalogue/materiel/tab-35-1.jpg'),
  ('TAB-36', 'Socle cylindrique blanc 44 × 60 cm', '44 × 60 cm', 1, '/catalogue/materiel/tab-36-1.jpg'),
  ('TAB-37', 'Socle cylindrique blanc 48 × 74 cm', '48 × 74 cm', 1, '/catalogue/materiel/tab-37-1.jpg'),
  ('TAB-38', 'Socle cylindrique blanc 85 × 43 cm', '85 × 43 cm', 1, '/catalogue/materiel/tab-38-1.jpg')
) as v(code, name, dims, qty, p1)
where not exists (select 1 from public.stock_items s where upper(s.code) = upper(v.code));

-- ==================== 20261209000090_inventaire_9dec_soir.sql ====================
-- 9 déc soir : inventaire de la propriétaire (3 lots de photos avec quantités).
-- Articles déjà présents : quantité et photo mises à jour (pas de doublon). Les autres sont ajoutés.

-- Grand chevalet bois naturel : 2 (DEC-09)
update public.stock_items set name = 'Grand chevalet en bois naturel', qty_good = 2,
  photo_paths = array_remove(array_prepend(photo_path, coalesce(photo_paths, '{}')), '/catalogue/materiel/dec-09-3.jpg'),
  photo_path = '/catalogue/materiel/dec-09-3.jpg', updated_at = now()
where upper(code) = 'DEC-09' and photo_path is distinct from '/catalogue/materiel/dec-09-3.jpg';

-- Petit chevalet en bois blanc : 18 (DEC-07)
update public.stock_items set name = 'Petit chevalet en bois blanc', qty_good = 18,
  photo_paths = array_remove(array_prepend(photo_path, coalesce(photo_paths, '{}')), '/catalogue/materiel/dec-07-3.jpg'),
  photo_path = '/catalogue/materiel/dec-07-3.jpg', updated_at = now()
where upper(code) = 'DEC-07' and photo_path is distinct from '/catalogue/materiel/dec-07-3.jpg';

-- Table basse rectangulaire bois 160 × 80 : 3, avec ses deux photos (TAB-34)
update public.stock_items set name = 'Table basse rectangulaire en bois', qty_good = 3,
  photo_path = '/catalogue/materiel/tab-34-2.jpg',
  photo_paths = array['/catalogue/materiel/tab-34-3.jpg', '/catalogue/materiel/tab-34-1.jpg'], updated_at = now()
where upper(code) = 'TAB-34' and photo_path is distinct from '/catalogue/materiel/tab-34-2.jpg';

-- Nouveaux articles
insert into public.stock_items (code, name, category_id, color, material, dimensions, qty_good, unit, photo_path, photo_paths, notes)
select v.code, v.name, (select id from public.stock_categories c where c.name = v.cat limit 1),
       nullif(v.color, ''), nullif(v.material, ''), nullif(v.dims, ''), v.qty, v.unit, v.p1, '{}'::text[], nullif(v.note, '')
from (values
  ('MET-01', 'Grand pied métallique à base rectangulaire', 'Structures & métal', 'Noir', 'Métal', '', 4, 'pièce', '/catalogue/materiel/met-01-1.jpg', ''),
  ('MET-02', 'Petit pied métallique à base rectangulaire', 'Structures & métal', 'Rouge', 'Métal', '', 1, 'pièce', '/catalogue/materiel/met-02-1.jpg', ''),
  ('MET-03', 'Pied métallique noir 1,60 m', 'Structures & métal', 'Noir', 'Métal', 'hauteur 1,60 m', 5, 'pièce', '/catalogue/materiel/met-03-1.jpg', ''),
  ('TAB-39', 'Socle cylindrique blanc à lattes 43 × 80 cm', 'Tables & mobilier', 'Blanc', 'Bois', '43 × 80 cm', 3, 'pièce', '/catalogue/materiel/tab-39-1.jpg', ''),
  ('TAB-40', 'Socle cylindrique cannelé blanc 40 × 80 cm', 'Tables & mobilier', 'Blanc', 'Bois', '40 × 80 cm', 2, 'pièce', '/catalogue/materiel/tab-40-1.jpg', ''),
  ('TAB-41', 'Socle rectangulaire bleu 37 × 90 cm', 'Tables & mobilier', 'Bleu ciel', 'Bois', 'L 37 cm, H 90 cm', 2, 'pièce', '/catalogue/materiel/tab-41-1.jpg', ''),
  ('DEC-21', 'Grand chevalet bleu', 'Décoration', 'Bleu', 'Bois', '', 1, 'pièce', '/catalogue/materiel/dec-21-1.jpg', ''),
  ('DEC-22', 'Boîte à pop-corn géante rose et blanc', 'Décoration', 'Rose et blanc', 'Bois', '', 2, 'pièce', '/catalogue/materiel/dec-22-1.jpg', ''),
  ('DEC-23', 'Peluche lion', 'Décoration', 'Fauve', 'Peluche', '', 1, 'pièce', '/catalogue/materiel/dec-23-1.jpg', ''),
  ('DEC-24', 'Peluche tricératops', 'Décoration', 'Orange', 'Peluche', '', 1, 'pièce', '/catalogue/materiel/dec-24-1.jpg', ''),
  ('DEC-25', 'Peluche singe', 'Décoration', 'Orange', 'Peluche', '', 1, 'pièce', '/catalogue/materiel/dec-25-1.jpg', ''),
  ('DEC-26', 'Peluche éléphant', 'Décoration', 'Gris', 'Peluche', '', 1, 'pièce', '/catalogue/materiel/dec-26-1.jpg', ''),
  ('LET-19', 'Lettres BABY (B × 2, A, Y)', 'Chiffres & lettres géantes', 'Blanc', 'Bois', '', 1, 'ensemble', '/catalogue/materiel/let-19-1.jpg', '1 ensemble = 4 lettres'),
  ('LET-20', 'Lettre décorative H', 'Chiffres & lettres géantes', 'Blanc', 'Bois', '', 1, 'pièce', '/catalogue/materiel/let-20-1.jpg', ''),
  ('LET-21', 'Lettre décorative O', 'Chiffres & lettres géantes', 'Blanc cassé', 'Bois', '', 1, 'pièce', '/catalogue/materiel/let-21-1.jpg', ''),
  ('LUM-04', 'Lampadaire vintage à franges', 'Lumières', 'Vert et doré', 'Métal, tissu', '', 1, 'pièce', '/catalogue/materiel/lum-04-1.jpg', ''),
  ('SAL-13', 'Parasol jaune et blanc', 'Salons & chaises', 'Jaune et blanc', 'Tissu', '', 3, 'pièce', '/catalogue/materiel/sal-13-1.jpg', ''),
  ('TIS-01', 'Rouleau de moquette bleu marine', 'Tissus & nappes', 'Bleu marine', 'Moquette', '', 1, 'rouleau', '/catalogue/materiel/tis-01-1.jpg', ''),
  ('TIS-02', 'Rouleau de moquette beige', 'Tissus & nappes', 'Beige', 'Moquette', '', 1, 'rouleau', '/catalogue/materiel/tis-02-1.jpg', ''),
  ('PAN-Q', 'Panneau rectangulaire en bois', 'Panneaux & estrades', 'Bois foncé', 'Bois', '', 3, 'pièce', '/catalogue/materiel/pan-q-1.jpg', ''),
  ('OUT-01', 'Bouteille de gaz', 'Outillage & machines', 'Orange', 'Métal', '', 2, 'pièce', '/catalogue/materiel/out-01-1.jpg', '')
) as v(code, name, cat, color, material, dims, qty, unit, p1, note)
where not exists (select 1 from public.stock_items s where upper(s.code) = upper(v.code));

-- ==================== 20261209000091_supports_plateaux.sql ====================
-- 9 déc soir : rubrique « Supports à gâteau et plateaux » (nom choisi par la propriétaire) + 9 plateaux et supports en bois.
-- La rubrique existante « Supports à gâteau » est renommée (ses articles SUP-1…31 restent dedans) ; sinon elle est créée.
update public.stock_categories set name = 'Supports à gâteau et plateaux'
where name = 'Supports à gâteau' and not exists (select 1 from public.stock_categories where name = 'Supports à gâteau et plateaux');
insert into public.stock_categories (name, icon, color, sort_order)
select 'Supports à gâteau et plateaux', 'box', 'ochre', 72
where not exists (select 1 from public.stock_categories where name = 'Supports à gâteau et plateaux');

insert into public.stock_items (code, name, category_id, color, material, qty_good, unit, photo_path, photo_paths, notes)
select v.code, v.name, (select id from public.stock_categories c where c.name = 'Supports à gâteau et plateaux' limit 1),
       v.color, 'Bois', v.qty, 'pièce', v.p1, '{}'::text[], nullif(v.note, '')
from (values
  ('SUP-32', 'Présentoir rond en bois sur pied', 'Bois naturel', 1, '/catalogue/materiel/sup-32-1.jpg', ''),
  ('SUP-33', 'Petit plateau rectangulaire en bois foncé', 'Bois foncé', 1, '/catalogue/materiel/sup-33-1.jpg', ''),
  ('SUP-34', 'Plateau rectangulaire en bois avec poignées', 'Bois clair', 1, '/catalogue/materiel/sup-34-1.jpg', ''),
  ('SUP-35', 'Plateau rond en bois patiné', 'Bois patiné', 1, '/catalogue/materiel/sup-35-1.jpg', ''),
  ('SUP-36', 'Planche rectangulaire en bois avec manche', 'Bois brut', 1, '/catalogue/materiel/sup-36-1.jpg', ''),
  ('SUP-37', 'Bac rectangulaire en bois clair', 'Bois clair', 1, '/catalogue/materiel/sup-37-1.jpg', ''),
  ('SUP-38', 'Coupelle ronde en bois', 'Bois naturel', 2, '/catalogue/materiel/sup-38-1.jpg', ''),
  ('SUP-39', 'Plateau rond en bois avec manche', 'Bois foncé', 1, '/catalogue/materiel/sup-39-1.jpg', ''),
  ('SUP-40', 'Plateau compartimenté en bois foncé (6 cases)', 'Bois foncé', 1, '/catalogue/materiel/sup-40-1.jpg', 'Quantité à confirmer')
) as v(code, name, color, qty, p1, note)
where not exists (select 1 from public.stock_items s where upper(s.code) = upper(v.code));

-- ==================== 20261209000092_peluches_moquette_deco.sql ====================
-- 9 déc soir (rangement demandé par la propriétaire) : ours et peluches → « Peluches » ; moquettes → « Moquette et tapis » ; le reste → Décoration.
insert into public.stock_categories (name, icon, color, sort_order)
select 'Peluches', 'gift', 'plum', 82 where not exists (select 1 from public.stock_categories where name = 'Peluches');
insert into public.stock_categories (name, icon, color, sort_order)
select 'Moquette et tapis', 'box', 'mist', 84 where not exists (select 1 from public.stock_categories where name = 'Moquette et tapis');

-- Peluches d'hier (lion, tricératops, singe, éléphant) rangées dans « Peluches » ; 2e photo de l'éléphant.
update public.stock_items set category_id = (select id from public.stock_categories where name = 'Peluches' limit 1)
where upper(code) in ('DEC-23','DEC-24','DEC-25','DEC-26');
update public.stock_items set photo_paths = array_append(coalesce(photo_paths,'{}'), '/catalogue/materiel/dec-26-2.jpg')
where upper(code) = 'DEC-26' and not ('/catalogue/materiel/dec-26-2.jpg' = any(coalesce(photo_paths,'{}')));

-- Moquettes (déjà créées hier) rangées dans « Moquette et tapis » + nouvelle photo.
update public.stock_items set category_id = (select id from public.stock_categories where name = 'Moquette et tapis' limit 1)
where upper(code) in ('TIS-01','TIS-02');
update public.stock_items set photo_paths = array_append(coalesce(photo_paths,'{}'), '/catalogue/materiel/' || lower(code) || '-2.jpg')
where upper(code) in ('TIS-01','TIS-02') and not (('/catalogue/materiel/' || lower(code) || '-2.jpg') = any(coalesce(photo_paths,'{}')));

insert into public.stock_items (code, name, category_id, color, material, qty_good, unit, photo_path, photo_paths, notes)
select v.code, v.name, (select id from public.stock_categories c where c.name = v.cat limit 1),
       v.color, v.mat, v.qty, 'pièce', v.p1, '{}'::text[], nullif(v.note, '')
from (values
  ('PEL-01', 'Grand ours brun doré', 'Peluches', 'Brun doré', 'Peluche', 1, '/catalogue/materiel/pel-01-1.jpg', ''),
  ('PEL-02', 'Ours en peluche marron (nœud bleu)', 'Peluches', 'Marron', 'Peluche', 5, '/catalogue/materiel/pel-02-1.jpg', ''),
  ('PEL-03', 'Ourson crème aux coussinets cœur', 'Peluches', 'Crème', 'Peluche', 6, '/catalogue/materiel/pel-03-1.jpg', ''),
  ('PEL-04', 'Lapin en peluche crème', 'Peluches', 'Crème', 'Peluche', 2, '/catalogue/materiel/pel-04-1.jpg', ''),
  ('DEC-27', 'Abat-jour fuchsia à franges écrues', 'Décoration', 'Fuchsia', 'Velours', 1, '/catalogue/materiel/dec-27-1.jpg', ''),
  ('DEC-28', 'Abat-jour vert sauge à franges brunes', 'Décoration', 'Vert sauge', 'Velours', 1, '/catalogue/materiel/dec-28-1.jpg', ''),
  ('DEC-29', 'Boule à facettes argentée', 'Décoration', 'Argent', 'Miroir', 1, '/catalogue/materiel/dec-29-1.jpg', ''),
  ('DEC-30', 'Guirlande de boules en tissu beige', 'Décoration', 'Beige', 'Tissu', 1, '/catalogue/materiel/dec-30-1.jpg', 'Quantité à confirmer'),
  ('DEC-31', 'Tassbih Ramadan terracotta', 'Décoration', 'Terracotta', 'Tissu', 1, '/catalogue/materiel/dec-31-1.jpg', ''),
  ('DEC-32', 'Dessous de table rouge (petit modèle)', 'Décoration', 'Rouge', 'Velours', 2, '/catalogue/materiel/dec-32-1.jpg', ''),
  ('DEC-33', 'Dessous de table rouge (grand modèle)', 'Décoration', 'Rouge', 'Velours', 2, '/catalogue/materiel/dec-33-1.jpg', '')
) as v(code, name, cat, color, mat, qty, p1, note)
where not exists (select 1 from public.stock_items s where upper(s.code) = upper(v.code));

-- ==================== 20261209000110_factures_manquantes.sql ====================
-- Factures manquantes : Ayman peut voir les paiements sans facture (achat) et les virements reçus
-- sans facture (vente), joindre la facture et corriger le nom. Rien d'autre de la compta.
insert into public.permissions (key, label, module, sort_order)
values ('invoices.missing', 'Factures manquantes : voir et joindre', 'finance', 95)
on conflict (key) do update set label = excluded.label;

insert into public.employee_permissions (employee_id, permission, granted)
select e.id, 'invoices.missing', true from public.employees e
where e.status = 'actif' and e.first_name ilike 'ayman%'
on conflict (employee_id, permission) do update set granted = true;

alter table public.bank_lines add column if not exists invoice_file text;

-- ==================== 20261209000111_factures_manquantes_ayman.sql ====================
-- Factures manquantes : accès donné à Ayman (prénom écrit Ayman, Aymane, Aymen, Aiman…) + notification à la propriétaire.
insert into public.employee_permissions (employee_id, permission, granted)
select e.id, 'invoices.missing', true from public.employees e
where e.status = 'actif' and (e.first_name ilike 'aym%' or e.first_name ilike 'aim%' or e.first_name ilike 'eym%' or e.last_name ilike 'aym%')
on conflict (employee_id, permission) do update set granted = true;

insert into public.notifications (recipient_id, kind, title, body, link, dedupe_key)
select o.employee_id, 'info', 'Factures manquantes : accès',
  coalesce((select 'Accès donné à : ' || string_agg(e.first_name || coalesce(' ' || e.last_name, ''), ', ')
    from public.employees e join public.employee_permissions ep on ep.employee_id = e.id
    where ep.permission = 'invoices.missing' and ep.granted and e.status = 'actif'),
    'Personne trouvé : dans Équipe, ouvrez la fiche d''Ayman et cochez « Factures manquantes ».'),
  '/equipe', 'acces-factures-manquantes-9dec'
from public.finance_owner o
on conflict do nothing;

-- ==================== 20261209000112_ayman_factures_lecture.sql ====================
-- Ayman (permission « invoices.missing ») voit, en lecture, les mêmes factures d'achat et de vente que la propriétaire.
-- Écriture inchangée (propriétaire seule) ; le reste de la compta reste fermé.
drop policy if exists exp_read_invoices on public.expenses;
create policy exp_read_invoices on public.expenses for select to authenticated using (public.has_perm('invoices.missing'));
drop policy if exists invoices_read_missing on public.invoices;
create policy invoices_read_missing on public.invoices for select to authenticated using (public.has_perm('invoices.missing'));
drop policy if exists ilines_read_missing on public.invoice_lines;
create policy ilines_read_missing on public.invoice_lines for select to authenticated using (public.has_perm('invoices.missing'));
drop policy if exists payments_read_missing on public.payments;
create policy payments_read_missing on public.payments for select to authenticated using (public.has_perm('invoices.missing'));
update public.permissions set label = 'Factures d''achat et de vente (lecture, + factures manquantes)' where key = 'invoices.missing';

-- ==================== 20261213000093_facture_cachet_reglement.sql ====================
-- 13 déc : cachet + signature de la société (image envoyée par la propriétaire dans Paramètres), imprimé sur les factures ;
-- mode de règlement de la facture (Virement, Chèque, Espèces, Carte).
alter table public.company_settings add column if not exists stamp_path text;
alter table public.invoices add column if not exists payment_method text;
-- Stockage privé (aucune règle d'accès : seul le serveur lit et écrit, puis donne un lien signé).
insert into storage.buckets (id, name, public, file_size_limit) values ('company-assets', 'company-assets', false, 5242880)
on conflict (id) do nothing;

-- ==================== 20261214000094_jours_speciaux.sql ====================
-- 14 déc : « jours spéciaux » du pointage = horaire d'un jour précis qui remplace l'horaire habituel,
-- pour tout le monde (employee_id null) ou pour une personne (prioritaire). Heures vides = jour de repos.
create table if not exists public.schedule_overrides (
  id uuid primary key default gen_random_uuid(),
  work_date date not null,
  employee_id uuid references public.employees (id) on delete cascade,
  start_t time,
  end_t time,
  reason text not null default '',
  created_at timestamptz not null default now(),
  check ((start_t is null and end_t is null) or (start_t is not null and end_t is not null and end_t > start_t))
);
create unique index if not exists schedule_overrides_uniq on public.schedule_overrides (work_date, coalesce(employee_id, '00000000-0000-0000-0000-000000000000'::uuid));
alter table public.schedule_overrides enable row level security;
drop policy if exists schedule_overrides_read on public.schedule_overrides;
create policy schedule_overrides_read on public.schedule_overrides for select to authenticated using (true);
drop policy if exists schedule_overrides_write on public.schedule_overrides;
create policy schedule_overrides_write on public.schedule_overrides for all to authenticated
  using ((select public.has_perm('settings.manage'))) with check ((select public.has_perm('settings.manage')));

create or replace function public.scheduled_hours(p_employee uuid, p_date date, out start_t time, out end_t time, out grace int)
language plpgsql stable security definer set search_path = public as $$
declare
  s public.work_schedules;
  d jsonb;
  o public.schedule_overrides;
begin
  select ws.* into s from public.employees e
  left join public.work_schedules ws on ws.id = e.schedule_id
  where e.id = p_employee;
  if s.id is null then
    select * into s from public.work_schedules where is_default limit 1;
  end if;
  grace := coalesce(s.grace_minutes, 10);
  -- jour spécial : celui de la personne d'abord, sinon celui de tout le monde
  select * into o from public.schedule_overrides x
  where x.work_date = p_date and (x.employee_id = p_employee or x.employee_id is null)
  order by (x.employee_id is null) limit 1;
  if o.id is not null then
    start_t := o.start_t; end_t := o.end_t;
    return;
  end if;
  if s.id is null then return; end if;
  d := s.days -> extract(isodow from p_date)::int::text;
  if d is null or d ->> 'start' is null then return; end if;
  start_t := (d ->> 'start')::time;
  end_t := (d ->> 'end')::time;
end $$;

-- Demande de la propriétaire (14 déc) : samedi 12 et dimanche 13 travaillés → lundi 14 offert à tous ;
-- mardi 15 : Khaoula et Ayman à 9 h (ils n'ont pas travaillé dimanche), tous les autres à 12 h.
insert into public.schedule_overrides (work_date, employee_id, start_t, end_t, reason)
values ('2026-12-14', null, null, null, 'Jour offert (week-end travaillé)'),
       ('2026-12-15', null, '12:00', '18:00', 'Début à 12 h (week-end travaillé)')
on conflict do nothing;
do $$
declare v_n text; v_id uuid; v_c int;
begin
  foreach v_n in array array['khaoula', 'ayman'] loop
    select count(*), min(id::text)::uuid into v_c, v_id from public.employees
    where status = 'actif' and lower(first_name) like v_n || '%';
    if v_c = 1 then
      insert into public.schedule_overrides (work_date, employee_id, start_t, end_t, reason)
      values ('2026-12-15', v_id, '09:00', '18:00', 'Début à 9 h (pas travaillé dimanche)') on conflict do nothing;
    else
      raise notice 'Jour spécial 15 déc : % trouvé(s) pour %', v_c, v_n;
    end if;
  end loop;
end $$;
-- synthèses déjà calculées pour ces jours : on les recalcule
select public.recompute_attendance_day(a.employee_id, a.work_date)
from public.attendance_days a where a.work_date in ('2026-12-14', '2026-12-15');

-- ==================== 20261215000095_rapprochement_kiosque_hors_ligne.sql ====================
-- 15 déc : refonte de l'interface.
-- 1) Rapprochement bancaire : une opération du relevé peut régler une ou plusieurs factures d'achat (montant affecté par facture).
-- 2) Kiosque hors connexion : le pointage gardé sur le kiosque est envoyé au retour du réseau, à l'heure où il a été fait.

create table if not exists public.bank_allocations (
  id uuid primary key default gen_random_uuid(),
  bank_line_id uuid not null references public.bank_lines (id) on delete cascade,
  expense_id uuid not null references public.expenses (id) on delete cascade,
  amount numeric(12, 2) not null check (amount > 0),
  created_by uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now()
);
create index if not exists bank_allocations_line_idx on public.bank_allocations (bank_line_id);
create index if not exists bank_allocations_expense_idx on public.bank_allocations (expense_id);
alter table public.bank_allocations enable row level security;
drop policy if exists bank_allocations_owner on public.bank_allocations;
create policy bank_allocations_owner on public.bank_allocations for all to authenticated
  using ((select public.has_perm('finance.view'))) with check ((select public.has_perm('finance.view')));

-- Pointage fait sur le kiosque sans réseau : mêmes contrôles que kiosk_punch (poste, wifi, PIN, ordre des pointages),
-- puis l'heure est remise à celle de l'appui (même jour, 12 h au plus, jamais dans le futur) et la journée recalculée.
create or replace function public.kiosk_punch_offline(p_token text, p_employee uuid, p_pin text, p_kind public.punch_kind, p_at timestamptz,
  p_ip text default null, p_motif text default null)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_res jsonb;
  v_today date := public.local_today();
  v_id uuid;
begin
  if p_at is null or p_at > now() + interval '2 minutes' or p_at < now() - interval '12 hours'
     or (p_at at time zone 'Africa/Casablanca')::date <> v_today then
    return jsonb_build_object('ok', false, 'error', 'Pointage hors connexion trop ancien : demandez à la direction de le corriger.');
  end if;
  v_res := public.kiosk_punch(p_token, p_employee, p_pin, p_kind, p_ip, p_motif, null);
  if coalesce((v_res ->> 'ok')::boolean, false) then
    select id into v_id from public.time_punches
    where employee_id = p_employee and work_date = v_today and not voided and kind = p_kind
    order by created_at desc limit 1;
    update public.time_punches set punched_at = least(p_at, now()),
      note = trim(both ' ' from coalesce(note, '') || ' (enregistré hors connexion)')
    where id = v_id;
    perform public.recompute_attendance_day(p_employee, v_today);
    v_res := v_res || jsonb_build_object('at', least(p_at, now()), 'offline', true);
  end if;
  return v_res;
end $$;
revoke execute on function public.kiosk_punch_offline(text, uuid, text, public.punch_kind, timestamptz, text, text) from public, anon, authenticated;
grant execute on function public.kiosk_punch_offline(text, uuid, text, public.punch_kind, timestamptz, text, text) to service_role;

-- ==================== 20261215000095_retrait_acces_ghita.sql ====================
-- 15 déc : la propriétaire retire l'accès de Ghita à Bohemia OS.
-- Compte de connexion bloqué (réversible) + sessions fermées ; la fiche employé et tout l'historique restent.
do $$
declare v_c int; v_user uuid;
begin
  select count(*), min(user_id::text)::uuid into v_c, v_user from public.employees where lower(first_name) like 'ghita%';
  if v_c <> 1 then raise notice 'Retrait accès : % fiche(s) trouvée(s)', v_c; return; end if;
  if v_user is null then raise notice 'Retrait accès : pas de compte de connexion'; return; end if;
  update auth.users set banned_until = 'infinity' where id = v_user;
  delete from auth.sessions where user_id = v_user;
  delete from auth.refresh_tokens where user_id = v_user::text;
  raise notice 'Retrait accès : fait';
exception when others then
  raise notice 'Retrait accès : impossible (%)', sqlerrm;
end $$;

-- ==================== 20261215000300_parcours_evenements.sql ====================
-- 15 déc : parcours Événements (création rapide en brouillon, demande / option / confirmé, activité, fiche en 6 sections).
-- Rien n'est supprimé : les colonnes existantes restent, les nouvelles sont facultatives.

-- 1) Statut « Option » entre la demande (prospect) et l'événement confirmé.
alter type public.event_status add value if not exists 'option' after 'devis_envoye';

-- 2) Brouillon : la date peut être inconnue au premier appel.
alter table public.events alter column event_date drop not null;

-- 3) Activité (Bohemia Events / Bohemia Birthdays), ville, brief, événement d'origine (duplication).
alter table public.events add column if not exists activity text not null default 'events';
alter table public.events drop constraint if exists events_activity_check;
alter table public.events add constraint events_activity_check check (activity in ('events', 'birthdays'));
alter table public.events add column if not exists city text;
alter table public.events add column if not exists brief text;
alter table public.events add column if not exists duplicated_from uuid references public.events (id) on delete set null;
-- Les anniversaires existants passent dans l'activité Bohemia Birthdays.
update public.events set activity = 'birthdays' where event_type = 'anniversaire' and activity = 'events';
create index if not exists events_status_idx on public.events (status);

-- 4) Tâches automatiques : rien tant que c'est une demande ou une option, ou que la date manque.
create or replace function public.generate_event_tasks(p_event uuid)
returns int language plpgsql security definer set search_path = public as $$
declare
  e public.events;
  t public.task_templates;
  v_due date;
  v_n int := 0;
  v_today date := public.local_today();
begin
  if auth.uid() is not null and not (public.has_perm('events.manage') or public.has_perm('tasks.create')) then raise exception 'Permission refusée'; end if;
  select * into e from public.events where id = p_event;
  if e.id is null or e.event_date is null or e.status::text in ('prospect', 'option', 'annule', 'realise', 'cloture') then return 0; end if;
  for t in
    select * from public.task_templates
    where is_active and (cardinality(event_types) = 0 or e.event_type = any (event_types))
    order by sort_order
  loop
    v_due := e.event_date + t.offset_days;
    insert into public.tasks (title, description, expected_result, assignee_id, department_id, event_id, priority,
      planned_date, due_date, due_time, requires_validation, created_by, template_id, auto_generated)
    values (t.title, t.description, t.expected_result,
      coalesce(t.assignee_id, public.department_lead(t.department_id)), t.department_id, e.id,
      case when v_due < v_today and t.priority in ('normale', 'basse') then 'haute' else t.priority end,
      greatest(v_due, v_today), greatest(v_due, v_today), t.due_time, t.requires_validation,
      coalesce(public.current_employee_id(), e.created_by), t.id, true)
    on conflict (event_id, template_id) where template_id is not null and event_id is not null do nothing;
    if found then v_n := v_n + 1; end if;
  end loop;
  return v_n;
end $$;

create or replace function public.events_auto_tasks()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_shift int;
begin
  if tg_op = 'INSERT' then
    perform public.generate_event_tasks(new.id);
  elsif (new.status is distinct from old.status and old.status::text in ('prospect', 'option'))
     or (old.event_date is null and new.event_date is not null) then
    perform public.generate_event_tasks(new.id);
  end if;
  if tg_op = 'UPDATE' and old.event_date is not null and new.event_date is not null and new.event_date is distinct from old.event_date then
    v_shift := new.event_date - old.event_date;
    update public.tasks set
      due_date = greatest(due_date + v_shift, public.local_today()),
      planned_date = greatest(coalesce(planned_date, due_date) + v_shift, public.local_today())
    where event_id = new.id and auto_generated and status in ('a_faire', 'en_attente');
  end if;
  if tg_op = 'UPDATE' and new.status = 'annule' and old.status <> 'annule' then
    update public.tasks set status = 'termine', completed_at = now(), blocked_reason = 'Événement annulé'
    where event_id = new.id and auto_generated and status in ('a_faire', 'en_attente');
  end if;
  return new;
end $$;

-- 5) Conflits de matériel sur une période : pour chaque article réservé, la quantité qui manque et les autres dossiers concernés.
create or replace function public.stock_conflicts(p_from date, p_to date)
returns table (event_id uuid, item_id uuid, item_name text, wanted int, available int, missing int, others uuid[])
language sql stable security definer set search_path = public as $$
  select ei.event_id, ei.item_id, i.name, ei.qty, public.stock_available(ei.item_id, ei.event_id),
         ei.qty - public.stock_available(ei.item_id, ei.event_id),
         array(select o.event_id from public.event_items o join public.events eo on eo.id = o.event_id
               where o.item_id = ei.item_id and o.event_id <> ei.event_id and o.status <> 'retourne' and eo.status <> 'annule'
                 and public.events_overlap(eo.id, ei.event_id))
  from public.event_items ei
  join public.events e on e.id = ei.event_id
  join public.stock_items i on i.id = ei.item_id
  where e.status <> 'annule' and ei.status <> 'retourne' and e.event_date between p_from and p_to
    and ei.qty > public.stock_available(ei.item_id, ei.event_id)
$$;
revoke execute on function public.stock_conflicts(date, date) from public, anon;
grant execute on function public.stock_conflicts(date, date) to authenticated;

-- ==================== 20261215000301_vehicule_mission.sql ====================
-- 15 déc : le véhicule d'une mission (chauffeur, livraison, démontage) pour repérer les chevauchements de véhicule.
alter table public.event_assignments add column if not exists vehicle_id uuid references public.vehicles (id) on delete set null;
create index if not exists event_assignments_vehicle_idx on public.event_assignments (vehicle_id, start_at) where vehicle_id is not null;
