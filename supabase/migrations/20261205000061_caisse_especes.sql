-- =====================================================================
-- BOHEMIA OS : Caisse espèces
-- - Une caisse par société (Bohemia Events et Bohemia Birthdays = la même société :
--   un journal commun, chaque mouvement porte son « Activité »).
-- - Rôle « Saisie caisse » : la propriétaire attribue une caisse à un employé (Ayman).
-- - Brouillon → définitif (le définitif seul compte dans le solde). Après, seule la
--   propriétaire corrige, avec historique. L'employé peut demander une correction.
-- - Reçus clients (RC-), bons de sortie (BS-), référence de chaque mouvement (CA-).
-- - Factures fournisseurs à récupérer, rappel hebdomadaire réglable (heure de Casablanca).
-- - Comptage de caisse (n'a aucun effet sur le solde), écarts validés par la propriétaire.
-- - Retraits / dépôts bancaires = transferts : hors chiffre d'affaires et hors charges.
-- Toutes les écritures passent par des fonctions contrôlées : aucune écriture directe.
-- Rejouable sans risque.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Permission « Saisie caisse »
-- ---------------------------------------------------------------------
insert into public.permissions (key, label, module, sort_order)
values ('cash.entry', 'Saisie caisse (entrées et sorties d''espèces de sa caisse)', 'Caisse', 58)
on conflict (key) do update set label = excluded.label, module = excluded.module;

-- ---------------------------------------------------------------------
-- Fournisseurs : peut-il fournir une facture ?
-- ---------------------------------------------------------------------
alter table public.suppliers add column if not exists can_invoice text not null default 'a_verifier';
alter table public.suppliers add column if not exists invoice_contact text;
do $$ begin
  alter table public.suppliers add constraint suppliers_can_invoice_chk check (can_invoice in ('oui', 'non', 'a_verifier'));
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------
create table if not exists public.cash_registers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  company_name text not null,
  activities text[] not null default '{}',
  opening_balance numeric(12, 2) not null default 0,
  opening_date date,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.cash_access (
  register_id uuid not null references public.cash_registers (id) on delete cascade,
  employee_id uuid not null references public.employees (id) on delete cascade,
  granted_by uuid references public.employees (id) on delete set null,
  granted_at timestamptz not null default now(),
  primary key (register_id, employee_id)
);

create table if not exists public.cash_movements (
  id uuid primary key default gen_random_uuid(),
  register_id uuid not null references public.cash_registers (id) on delete restrict,
  reference text not null unique default public.next_doc_number('CA'),
  kind text not null check (kind in ('client', 'depense', 'remboursement', 'avance', 'retour_avance',
                                     'retrait_banque', 'depot_banque', 'autre_entree', 'autre_sortie')),
  direction text not null check (direction in ('entree', 'sortie')),
  status text not null default 'brouillon' check (status in ('brouillon', 'definitif', 'annule')),
  op_date date not null default public.local_today(),
  amount numeric(12, 2) not null check (amount > 0),
  motif text not null check (length(trim(motif)) > 0),
  activity text,
  client_id uuid references public.clients (id) on delete set null,
  supplier_id uuid references public.suppliers (id) on delete set null,
  event_id uuid references public.events (id) on delete set null,
  employee_id uuid references public.employees (id) on delete set null,     -- membre de l'équipe (avance, remboursement)
  beneficiary text,                                                          -- bénéficiaire libre
  client_payment_type text check (client_payment_type in ('acompte', 'solde')),
  payment_id uuid references public.payments (id) on delete set null,
  payment_created boolean not null default false,                            -- paiement créé par la caisse (sinon : paiement existant relié)
  advance_id uuid references public.cash_movements (id) on delete set null,  -- retour d'avance → avance d'origine
  advance_settled_at timestamptz,                                            -- avance clôturée (monnaie rendue saisie)
  doc_number text unique,                                                    -- RC-… (reçu client) ou BS-… (bon de sortie)
  invoice_status text check (invoice_status in ('a_demander', 'demandee', 'recue', 'sans_facture', 'a_verifier')),
  invoice_last_request date,
  invoice_requests int not null default 0,
  invoice_received_at timestamptz,
  no_invoice_reason text,
  note text,
  created_by uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now(),
  posted_by uuid references public.employees (id) on delete set null,
  posted_at timestamptz,
  updated_at timestamptz not null default now()
);
create index if not exists cash_movements_register_idx on public.cash_movements (register_id, op_date);
create index if not exists cash_movements_invoice_idx on public.cash_movements (invoice_status) where invoice_status in ('a_demander', 'demandee', 'a_verifier');
create unique index if not exists cash_movements_payment_uq on public.cash_movements (payment_id) where payment_id is not null and status <> 'annule';

create table if not exists public.cash_attachments (
  id uuid primary key default gen_random_uuid(),
  movement_id uuid not null references public.cash_movements (id) on delete cascade,
  kind text not null default 'ticket' check (kind in ('ticket', 'facture', 'bon_livraison', 'recu', 'bordereau', 'justificatif', 'autre')),
  path text not null,
  file_name text,
  mime text,
  uploaded_by uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now()
);
create index if not exists cash_attachments_movement_idx on public.cash_attachments (movement_id);

create table if not exists public.cash_counts (
  id uuid primary key default gen_random_uuid(),
  register_id uuid not null references public.cash_registers (id) on delete cascade,
  count_date date not null default public.local_today(),
  counted_amount numeric(12, 2) not null check (counted_amount >= 0),
  expected_amount numeric(12, 2) not null,
  difference numeric(12, 2) not null,
  comment text,
  status text not null default 'soumis' check (status in ('soumis', 'valide')),
  counted_by uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now(),
  validated_by uuid references public.employees (id) on delete set null,
  validated_at timestamptz,
  validation_note text
);
create index if not exists cash_counts_register_idx on public.cash_counts (register_id, created_at desc);

create table if not exists public.cash_correction_requests (
  id uuid primary key default gen_random_uuid(),
  movement_id uuid not null references public.cash_movements (id) on delete cascade,
  reason text not null check (length(trim(reason)) > 0),
  status text not null default 'en_attente' check (status in ('en_attente', 'traitee', 'refusee')),
  requested_by uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now(),
  resolved_by uuid references public.employees (id) on delete set null,
  resolved_at timestamptz,
  resolution text
);

create table if not exists public.cash_movement_history (
  id bigint generated always as identity primary key,
  movement_id uuid not null references public.cash_movements (id) on delete cascade,
  action text not null,           -- creation, modification_brouillon, definitif, correction, annulation, facture, piece…
  reason text,
  old_data jsonb,
  new_data jsonb,
  actor_id uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now()
);
create index if not exists cash_history_movement_idx on public.cash_movement_history (movement_id, created_at);

create table if not exists public.cash_settings (
  id boolean primary key default true check (id),
  reminder_weekday int check (reminder_weekday between 1 and 7),   -- 1 = lundi … 7 = dimanche ; vide = pas de rappel
  reminder_time time,                                              -- heure de Casablanca ; vide = pas de rappel
  updated_at timestamptz not null default now()
);
insert into public.cash_settings default values on conflict (id) do nothing;

-- Une caisse pour la société (Bohemia Events + Bohemia Birthdays = activités de la même société)
insert into public.cash_registers (name, company_name, activities)
select 'Caisse ' || coalesce(nullif(trim(cs.legal_name), ''), 'Bohemia Events'), coalesce(nullif(trim(cs.legal_name), ''), 'Bohemia Events'),
       array['Bohemia Events', 'Bohemia Birthdays']
from public.company_settings cs
where not exists (select 1 from public.cash_registers);

-- Triggers génériques
drop trigger if exists t_touch on public.cash_registers;
create trigger t_touch before update on public.cash_registers for each row execute function public.touch_updated_at();
drop trigger if exists t_touch on public.cash_movements;
create trigger t_touch before update on public.cash_movements for each row execute function public.touch_updated_at();
drop trigger if exists t_audit on public.cash_registers;
create trigger t_audit after insert or update or delete on public.cash_registers for each row execute function public.audit_trigger();
drop trigger if exists t_audit on public.cash_movements;
create trigger t_audit after insert or update or delete on public.cash_movements for each row execute function public.audit_trigger();
drop trigger if exists t_audit on public.cash_access;
create trigger t_audit after insert or update or delete on public.cash_access for each row execute function public.audit_trigger();
drop trigger if exists t_audit on public.cash_counts;
create trigger t_audit after insert or update or delete on public.cash_counts for each row execute function public.audit_trigger();
drop trigger if exists t_audit on public.cash_attachments;
create trigger t_audit after insert or update or delete on public.cash_attachments for each row execute function public.audit_trigger();

-- ---------------------------------------------------------------------
-- Droits
-- ---------------------------------------------------------------------
create or replace function public.cash_is_manager()
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_perm('finance.view')
$$;

create or replace function public.cash_can_access(p_register uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.cash_is_manager() or exists (
    select 1 from public.cash_access a join public.employees e on e.id = a.employee_id
    where a.register_id = p_register and a.employee_id = public.current_employee_id() and e.status = 'actif'
  )
$$;

create or replace function public.cash_movement_register(p_movement uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select register_id from public.cash_movements where id = p_movement
$$;

alter table public.cash_registers enable row level security;
alter table public.cash_access enable row level security;
alter table public.cash_movements enable row level security;
alter table public.cash_attachments enable row level security;
alter table public.cash_counts enable row level security;
alter table public.cash_correction_requests enable row level security;
alter table public.cash_movement_history enable row level security;
alter table public.cash_settings enable row level security;

drop policy if exists cash_registers_read on public.cash_registers;
create policy cash_registers_read on public.cash_registers for select to authenticated using (public.cash_can_access(id));
drop policy if exists cash_registers_manage on public.cash_registers;
create policy cash_registers_manage on public.cash_registers for all to authenticated
  using (public.cash_is_manager()) with check (public.cash_is_manager());
drop policy if exists cash_access_read on public.cash_access;
create policy cash_access_read on public.cash_access for select to authenticated
  using (public.cash_is_manager() or employee_id = public.current_employee_id());
drop policy if exists cash_movements_read on public.cash_movements;
create policy cash_movements_read on public.cash_movements for select to authenticated using (public.cash_can_access(register_id));
drop policy if exists cash_attachments_read on public.cash_attachments;
create policy cash_attachments_read on public.cash_attachments for select to authenticated
  using (public.cash_can_access(public.cash_movement_register(movement_id)));
drop policy if exists cash_counts_read on public.cash_counts;
create policy cash_counts_read on public.cash_counts for select to authenticated using (public.cash_can_access(register_id));
drop policy if exists cash_corr_read on public.cash_correction_requests;
create policy cash_corr_read on public.cash_correction_requests for select to authenticated
  using (public.cash_can_access(public.cash_movement_register(movement_id)));
drop policy if exists cash_hist_read on public.cash_movement_history;
create policy cash_hist_read on public.cash_movement_history for select to authenticated
  using (public.cash_can_access(public.cash_movement_register(movement_id)));
drop policy if exists cash_settings_read on public.cash_settings;
create policy cash_settings_read on public.cash_settings for select to authenticated using (true);
drop policy if exists cash_settings_manage on public.cash_settings;
create policy cash_settings_manage on public.cash_settings for update to authenticated
  using (public.cash_is_manager()) with check (public.cash_is_manager());

-- Pas d'écriture directe : seules les fonctions ci-dessous écrivent.
revoke insert, update, delete on public.cash_movements, public.cash_attachments, public.cash_counts,
  public.cash_correction_requests, public.cash_movement_history, public.cash_access from anon, authenticated;
revoke all on public.cash_registers, public.cash_settings from anon;

-- Pièces jointes : stockage privé, dossier = identifiant de la caisse
insert into storage.buckets (id, name, public, file_size_limit)
values ('caisse', 'caisse', false, 20971520)
on conflict (id) do nothing;
drop policy if exists "caisse lecture" on storage.objects;
create policy "caisse lecture" on storage.objects for select to authenticated
  using (bucket_id = 'caisse' and (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$'
         and public.cash_can_access(((storage.foldername(name))[1])::uuid));
drop policy if exists "caisse depot" on storage.objects;
create policy "caisse depot" on storage.objects for insert to authenticated
  with check (bucket_id = 'caisse' and (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$'
              and public.cash_can_access(((storage.foldername(name))[1])::uuid));
drop policy if exists "caisse suppression" on storage.objects;
create policy "caisse suppression" on storage.objects for delete to authenticated
  using (bucket_id = 'caisse' and public.cash_is_manager());

-- ---------------------------------------------------------------------
-- Calculs
-- ---------------------------------------------------------------------
/** Solde : solde initial + mouvements définitifs (jusqu'à une date incluse, si donnée). */
create or replace function public.cash_balance(p_register uuid, p_until date default null)
returns numeric language plpgsql stable security definer set search_path = public as $$
declare v numeric;
begin
  if not public.cash_can_access(p_register) then raise exception 'Accès refusé à cette caisse'; end if;
  select r.opening_balance + coalesce((
    select sum(case when m.direction = 'entree' then m.amount else -m.amount end)
    from public.cash_movements m
    where m.register_id = r.id and m.status = 'definitif' and (p_until is null or m.op_date <= p_until)), 0)
  into v from public.cash_registers r where r.id = p_register;
  return coalesce(v, 0);
end $$;

create or replace function public.cash_direction(p_kind text)
returns text language sql immutable as $$
  select case when p_kind in ('client', 'retour_avance', 'retrait_banque', 'autre_entree') then 'entree' else 'sortie' end
$$;

/** Statut de facture proposé selon la fiche fournisseur. */
create or replace function public.cash_suggest_invoice(p_supplier uuid)
returns text language sql stable security definer set search_path = public as $$
  select case (select can_invoice from public.suppliers where id = p_supplier)
    when 'oui' then 'a_demander' when 'non' then 'sans_facture' else 'a_verifier' end
$$;

create or replace function public.cash_log(p_movement uuid, p_action text, p_reason text, p_old jsonb, p_new jsonb)
returns void language sql security definer set search_path = public as $$
  insert into public.cash_movement_history (movement_id, action, reason, old_data, new_data)
  values (p_movement, p_action, p_reason, p_old, p_new)
$$;

create or replace function public.cash_notify_managers(p_kind text, p_title text, p_body text, p_link text, p_dedupe text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  for v in select o.employee_id from public.finance_owner o join public.employees e on e.id = o.employee_id where e.status = 'actif' loop
    perform public.notify(v, p_kind, p_title, p_body, p_link, p_dedupe);
  end loop;
end $$;

-- Contrôle des champs selon le type de mouvement
create or replace function public.cash_check(m public.cash_movements)
returns void language plpgsql stable security definer set search_path = public as $$
declare r public.cash_registers; a public.cash_movements; v_returned numeric;
begin
  select * into r from public.cash_registers where id = m.register_id;
  if not found then raise exception 'Caisse introuvable'; end if;
  if m.amount is null or m.amount <= 0 then raise exception 'Le montant doit être supérieur à 0'; end if;
  if coalesce(trim(m.motif), '') = '' then raise exception 'Indiquez le motif'; end if;
  if m.activity is not null and cardinality(r.activities) > 0 and not (m.activity = any (r.activities)) then
    raise exception 'Activité inconnue pour cette caisse : %', m.activity;
  end if;
  if m.kind = 'client' then
    if m.client_id is null and m.event_id is null then raise exception 'Choisissez le client ou l''événement'; end if;
    if m.client_payment_type is null then raise exception 'Acompte ou solde ?'; end if;
  elsif m.kind = 'avance' then
    if m.employee_id is null then raise exception 'Choisissez le membre de l''équipe qui reçoit l''avance'; end if;
  elsif m.kind = 'retour_avance' then
    select * into a from public.cash_movements where id = m.advance_id;
    if not found or a.kind <> 'avance' or a.register_id <> m.register_id then raise exception 'Avance d''origine introuvable'; end if;
    if a.status <> 'definitif' then raise exception 'L''avance d''origine doit être enregistrée définitivement'; end if;
    select coalesce(sum(amount), 0) into v_returned from public.cash_movements
      where advance_id = a.id and kind = 'retour_avance' and status = 'definitif' and id <> m.id;
    if m.amount + v_returned > a.amount then raise exception 'La monnaie rendue dépasse le montant de l''avance (% DH)', a.amount; end if;
  elsif m.kind = 'remboursement' then
    if m.client_id is null and m.employee_id is null and m.supplier_id is null and coalesce(trim(m.beneficiary), '') = '' then
      raise exception 'Indiquez qui est remboursé';
    end if;
  end if;
  if m.invoice_status = 'sans_facture' and coalesce(trim(m.no_invoice_reason), '') = '' then
    raise exception 'Indiquez pourquoi il n''y a pas de facture';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Enregistrer (brouillon ou définitif)
-- p : {id?, register_id, kind, op_date, amount, motif, activity, client_id, supplier_id, event_id,
--      employee_id, beneficiary, client_payment_type, payment_id, advance_id, invoice_status,
--      no_invoice_reason, note}
-- ---------------------------------------------------------------------
create or replace function public.cash_save(p jsonb, p_post boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  old public.cash_movements;
  m public.cash_movements;
  v_kind text := p ->> 'kind';
  v_inv text;
begin
  if v_id is not null then
    select * into old from public.cash_movements where id = v_id for update;
    if not found then raise exception 'Mouvement introuvable'; end if;
    if not public.cash_can_access(old.register_id) then raise exception 'Accès refusé à cette caisse'; end if;
    if old.status <> 'brouillon' then raise exception 'Écriture définitive : demandez une correction'; end if;
    if old.created_by is distinct from public.current_employee_id() and not public.cash_is_manager() then
      raise exception 'Seul l''auteur du brouillon peut le modifier';
    end if;
    m := old;
  else
    m.register_id := nullif(p ->> 'register_id', '')::uuid;
    if m.register_id is null or not public.cash_can_access(m.register_id) then raise exception 'Accès refusé à cette caisse'; end if;
    m.id := gen_random_uuid();
    m.status := 'brouillon';
    m.created_by := public.current_employee_id();
  end if;

  if v_kind is null or v_kind not in ('client', 'depense', 'remboursement', 'avance', 'retour_avance', 'retrait_banque', 'depot_banque', 'autre_entree', 'autre_sortie') then
    raise exception 'Type de mouvement inconnu';
  end if;
  m.kind := v_kind;
  m.direction := public.cash_direction(v_kind);
  m.op_date := coalesce(nullif(p ->> 'op_date', '')::date, public.local_today());
  m.amount := nullif(p ->> 'amount', '')::numeric;
  m.motif := nullif(trim(p ->> 'motif'), '');
  m.activity := nullif(p ->> 'activity', '');
  m.client_id := case when v_kind in ('client', 'remboursement') then nullif(p ->> 'client_id', '')::uuid end;
  m.event_id := case when v_kind in ('client', 'depense', 'remboursement', 'avance', 'autre_entree', 'autre_sortie') then nullif(p ->> 'event_id', '')::uuid end;
  m.supplier_id := case when v_kind in ('depense', 'remboursement', 'autre_sortie') then nullif(p ->> 'supplier_id', '')::uuid end;
  m.employee_id := case when v_kind in ('avance', 'remboursement', 'retour_avance') then nullif(p ->> 'employee_id', '')::uuid end;
  m.beneficiary := nullif(trim(p ->> 'beneficiary'), '');
  m.client_payment_type := case when v_kind = 'client' then nullif(p ->> 'client_payment_type', '') end;
  m.payment_id := case when v_kind = 'client' then nullif(p ->> 'payment_id', '')::uuid end;
  m.advance_id := case when v_kind = 'retour_avance' then nullif(p ->> 'advance_id', '')::uuid end;
  m.note := nullif(trim(p ->> 'note'), '');
  m.no_invoice_reason := nullif(trim(p ->> 'no_invoice_reason'), '');
  if v_kind = 'depense' then
    v_inv := nullif(p ->> 'invoice_status', '');
    if v_inv is null then v_inv := case when m.supplier_id is null then 'a_verifier' else public.cash_suggest_invoice(m.supplier_id) end; end if;
    if v_inv not in ('a_demander', 'demandee', 'recue', 'sans_facture', 'a_verifier') then raise exception 'Statut de facture inconnu'; end if;
    if v_inv = 'recue' and not exists (select 1 from public.cash_attachments where movement_id = m.id and kind = 'facture') then
      -- « reçue » sans facture jointe : on garde « à demander » ; elle passera à « reçue » quand la facture sera jointe
      v_inv := 'a_demander';
    end if;
    if v_inv = 'demandee' and (old.invoice_status is distinct from 'demandee') then
      m.invoice_last_request := public.local_today();
      m.invoice_requests := coalesce(m.invoice_requests, 0) + 1;
    end if;
    m.invoice_status := v_inv;
  else
    m.invoice_status := null;
  end if;
  if v_kind = 'retour_avance' then
    select employee_id into m.employee_id from public.cash_movements where id = m.advance_id;
  end if;

  perform public.cash_check(m);

  if v_id is null then
    insert into public.cash_movements (id, register_id, kind, direction, status, op_date, amount, motif, activity, client_id, supplier_id,
      event_id, employee_id, beneficiary, client_payment_type, payment_id, advance_id, invoice_status, invoice_last_request,
      invoice_requests, no_invoice_reason, note, created_by)
    values (m.id, m.register_id, m.kind, m.direction, 'brouillon', m.op_date, m.amount, m.motif, m.activity, m.client_id, m.supplier_id,
      m.event_id, m.employee_id, m.beneficiary, m.client_payment_type, m.payment_id, m.advance_id, m.invoice_status, m.invoice_last_request,
      coalesce(m.invoice_requests, 0), m.no_invoice_reason, m.note, m.created_by);
    perform public.cash_log(m.id, 'creation', null, null, to_jsonb(m));
  else
    update public.cash_movements set kind = m.kind, direction = m.direction, op_date = m.op_date, amount = m.amount, motif = m.motif,
      activity = m.activity, client_id = m.client_id, supplier_id = m.supplier_id, event_id = m.event_id, employee_id = m.employee_id,
      beneficiary = m.beneficiary, client_payment_type = m.client_payment_type, payment_id = m.payment_id, advance_id = m.advance_id,
      invoice_status = m.invoice_status, invoice_last_request = m.invoice_last_request, invoice_requests = coalesce(m.invoice_requests, 0),
      no_invoice_reason = m.no_invoice_reason, note = m.note
    where id = m.id;
    perform public.cash_log(m.id, 'modification_brouillon', null, to_jsonb(old), to_jsonb(m));
  end if;

  if p_post then perform public.cash_post(m.id); end if;
  return m.id;
end $$;

-- ---------------------------------------------------------------------
-- Enregistrer définitivement : met à jour le solde, numérote le reçu / bon,
-- relie ou crée le paiement client (sans doublon), clôture l'avance.
-- ---------------------------------------------------------------------
create or replace function public.cash_post(p_movement uuid)
returns text language plpgsql security definer set search_path = public as $$
declare
  m public.cash_movements;
  pay public.payments;
  v_event uuid;
  v_doc text;
begin
  select * into m from public.cash_movements where id = p_movement for update;
  if not found then raise exception 'Mouvement introuvable'; end if;
  if not public.cash_can_access(m.register_id) then raise exception 'Accès refusé à cette caisse'; end if;
  if m.status <> 'brouillon' then raise exception 'Ce mouvement est déjà enregistré définitivement'; end if;
  if m.created_by is distinct from public.current_employee_id() and not public.cash_is_manager() then
    raise exception 'Seul l''auteur du brouillon peut l''enregistrer';
  end if;
  perform public.cash_check(m);

  if m.kind = 'client' then
    v_event := m.event_id;
    if m.payment_id is not null then
      -- Paiement déjà saisi (devis / facture) : on le relie, sans en créer un second
      select * into pay from public.payments where id = m.payment_id;
      if not found then raise exception 'Paiement à relier introuvable'; end if;
      if exists (select 1 from public.cash_movements where payment_id = pay.id and id <> m.id and status <> 'annule') then
        raise exception 'Ce paiement est déjà relié à un autre mouvement de caisse';
      end if;
      if pay.amount_mad <> m.amount then raise exception 'Le paiement existant est de % DH : le montant doit être identique', pay.amount_mad; end if;
      if m.event_id is not null and pay.event_id is not null and pay.event_id <> m.event_id then raise exception 'Ce paiement concerne un autre événement'; end if;
      update public.payments set method = 'Espèces' where id = pay.id and method is distinct from 'Espèces';
    else
      -- Même événement, même montant, en espèces, pas encore relié : on le relie automatiquement
      if v_event is not null then
        select p.* into pay from public.payments p
        where p.event_id = v_event and p.amount_mad = m.amount and lower(p.method) like 'esp%'
          and not exists (select 1 from public.cash_movements c where c.payment_id = p.id and c.status <> 'annule')
        order by abs(p.paid_on - m.op_date) limit 1;
      end if;
      if pay.id is not null then
        m.payment_id := pay.id;
      else
        insert into public.payments (event_id, amount_mad, paid_on, method, reference, note)
        values (v_event, m.amount, m.op_date, 'Espèces', m.reference,
                case m.client_payment_type when 'acompte' then 'Acompte' else 'Solde' end || ' en espèces (caisse)')
        returning id into m.payment_id;
        m.payment_created := true;
      end if;
    end if;
    v_doc := public.next_doc_number('RC');
  elsif m.direction = 'sortie' then
    v_doc := public.next_doc_number('BS');
  end if;

  update public.cash_movements set status = 'definitif', posted_by = public.current_employee_id(), posted_at = now(),
    payment_id = m.payment_id, payment_created = m.payment_created, doc_number = coalesce(doc_number, v_doc)
  where id = m.id;

  if m.kind = 'retour_avance' then
    update public.cash_movements set advance_settled_at = now() where id = m.advance_id and advance_settled_at is null;
  end if;
  perform public.cash_log(m.id, 'definitif', null, null, jsonb_build_object('doc_number', v_doc, 'payment_id', m.payment_id));
  return v_doc;
end $$;

create or replace function public.cash_delete_draft(p_movement uuid)
returns void language plpgsql security definer set search_path = public as $$
declare m public.cash_movements;
begin
  select * into m from public.cash_movements where id = p_movement;
  if not found then raise exception 'Mouvement introuvable'; end if;
  if not public.cash_can_access(m.register_id) then raise exception 'Accès refusé à cette caisse'; end if;
  if m.status <> 'brouillon' then raise exception 'Une écriture définitive ne se supprime pas'; end if;
  if m.created_by is distinct from public.current_employee_id() and not public.cash_is_manager() then raise exception 'Seul l''auteur peut supprimer son brouillon'; end if;
  delete from public.cash_movements where id = p_movement;
end $$;

-- Avance clôturée sans monnaie rendue (tout a été dépensé)
create or replace function public.cash_close_advance(p_movement uuid)
returns void language plpgsql security definer set search_path = public as $$
declare m public.cash_movements;
begin
  select * into m from public.cash_movements where id = p_movement;
  if not found or m.kind <> 'avance' then raise exception 'Avance introuvable'; end if;
  if not public.cash_can_access(m.register_id) then raise exception 'Accès refusé à cette caisse'; end if;
  if m.status <> 'definitif' then raise exception 'Enregistrez d''abord l''avance définitivement'; end if;
  update public.cash_movements set advance_settled_at = coalesce(advance_settled_at, now()) where id = m.id;
  perform public.cash_log(m.id, 'avance_cloturee', 'Aucune monnaie rendue', null, null);
end $$;

-- ---------------------------------------------------------------------
-- Pièces jointes et factures (n'ont jamais d'effet sur le solde)
-- ---------------------------------------------------------------------
create or replace function public.cash_add_attachment(p_movement uuid, p_kind text, p_path text, p_name text, p_mime text)
returns uuid language plpgsql security definer set search_path = public as $$
declare m public.cash_movements; v_id uuid;
begin
  select * into m from public.cash_movements where id = p_movement for update;
  if not found then raise exception 'Mouvement introuvable'; end if;
  if not public.cash_can_access(m.register_id) then raise exception 'Accès refusé à cette caisse'; end if;
  if m.status = 'annule' then raise exception 'Mouvement annulé'; end if;
  if p_path is null or split_part(p_path, '/', 1) <> m.register_id::text then raise exception 'Fichier mal rangé'; end if;
  insert into public.cash_attachments (movement_id, kind, path, file_name, mime)
  values (m.id, coalesce(p_kind, 'ticket'), p_path, p_name, p_mime) returning id into v_id;
  if p_kind = 'facture' and m.kind = 'depense' then
    update public.cash_movements set invoice_status = 'recue', invoice_received_at = now() where id = m.id;
  end if;
  perform public.cash_log(m.id, 'piece', p_kind, null, jsonb_build_object('fichier', p_name, 'type', p_kind));
  return v_id;
end $$;

create or replace function public.cash_remove_attachment(p_attachment uuid)
returns text language plpgsql security definer set search_path = public as $$
declare a public.cash_attachments; m public.cash_movements;
begin
  select * into a from public.cash_attachments where id = p_attachment;
  if not found then raise exception 'Pièce introuvable'; end if;
  select * into m from public.cash_movements where id = a.movement_id;
  if not (public.cash_is_manager() or (m.status = 'brouillon' and a.uploaded_by = public.current_employee_id() and public.cash_can_access(m.register_id))) then
    raise exception 'Seule la direction retire une pièce d''une écriture définitive';
  end if;
  delete from public.cash_attachments where id = a.id;
  if a.kind = 'facture' and m.invoice_status = 'recue'
     and not exists (select 1 from public.cash_attachments where movement_id = m.id and kind = 'facture') then
    update public.cash_movements set invoice_status = 'a_demander', invoice_received_at = null where id = m.id;
  end if;
  perform public.cash_log(m.id, 'piece_retiree', a.kind, jsonb_build_object('fichier', a.file_name), null);
  return a.path;
end $$;

create or replace function public.cash_set_invoice_status(p_movement uuid, p_status text, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
declare m public.cash_movements;
begin
  select * into m from public.cash_movements where id = p_movement for update;
  if not found then raise exception 'Mouvement introuvable'; end if;
  if not public.cash_can_access(m.register_id) then raise exception 'Accès refusé à cette caisse'; end if;
  if m.kind <> 'depense' then raise exception 'Le suivi de facture concerne les dépenses'; end if;
  if p_status not in ('a_demander', 'demandee', 'recue', 'sans_facture', 'a_verifier') then raise exception 'Statut inconnu'; end if;
  if p_status = 'recue' and not exists (select 1 from public.cash_attachments where movement_id = m.id and kind = 'facture') then
    raise exception 'Joignez la facture reçue';
  end if;
  if p_status = 'sans_facture' and coalesce(trim(coalesce(p_reason, m.no_invoice_reason)), '') = '' then
    raise exception 'Indiquez pourquoi il n''y a pas de facture';
  end if;
  update public.cash_movements set invoice_status = p_status,
    invoice_last_request = case when p_status = 'demandee' then public.local_today() else invoice_last_request end,
    invoice_requests = invoice_requests + case when p_status = 'demandee' then 1 else 0 end,
    no_invoice_reason = case when p_status = 'sans_facture' then coalesce(nullif(trim(p_reason), ''), no_invoice_reason) else no_invoice_reason end
  where id = m.id;
  perform public.cash_log(m.id, 'facture', p_reason, jsonb_build_object('statut', m.invoice_status), jsonb_build_object('statut', p_status));
end $$;

-- ---------------------------------------------------------------------
-- Corrections
-- ---------------------------------------------------------------------
create or replace function public.cash_request_correction(p_movement uuid, p_reason text)
returns uuid language plpgsql security definer set search_path = public as $$
declare m public.cash_movements; v uuid;
begin
  select * into m from public.cash_movements where id = p_movement;
  if not found then raise exception 'Mouvement introuvable'; end if;
  if not public.cash_can_access(m.register_id) then raise exception 'Accès refusé à cette caisse'; end if;
  if m.status <> 'definitif' then raise exception 'Un brouillon se modifie directement'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Précisez le motif de la correction'; end if;
  insert into public.cash_correction_requests (movement_id, reason) values (m.id, trim(p_reason)) returning id into v;
  perform public.cash_log(m.id, 'demande_correction', p_reason, null, null);
  perform public.cash_notify_managers('caisse', 'Caisse : correction demandée ' || m.reference, trim(p_reason), '/caisse/' || m.id);
  return v;
end $$;

-- Correction d'une écriture définitive (direction seule), avec historique.
-- p : mêmes clés que cash_save (seules celles présentes sont modifiées) ; p_cancel = annuler l'écriture.
create or replace function public.cash_correct(p_movement uuid, p jsonb, p_reason text, p_cancel boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare
  old public.cash_movements;
  m public.cash_movements;
begin
  if not public.cash_is_manager() then raise exception 'Seule la direction corrige une écriture définitive'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Indiquez le motif de la correction'; end if;
  select * into old from public.cash_movements where id = p_movement for update;
  if not found then raise exception 'Mouvement introuvable'; end if;
  if old.status <> 'definitif' then raise exception 'Seule une écriture définitive se corrige ici'; end if;
  m := old;
  if p_cancel then
    m.status := 'annule';
    if old.payment_id is not null then
      if old.payment_created then delete from public.payments where id = old.payment_id; end if;
      m.payment_id := null;
    end if;
    if old.kind = 'retour_avance' then update public.cash_movements set advance_settled_at = null where id = old.advance_id; end if;
  else
    if p ? 'op_date' then m.op_date := (p ->> 'op_date')::date; end if;
    if p ? 'amount' then m.amount := (p ->> 'amount')::numeric; end if;
    if p ? 'motif' then m.motif := nullif(trim(p ->> 'motif'), ''); end if;
    if p ? 'activity' then m.activity := nullif(p ->> 'activity', ''); end if;
    if p ? 'client_id' then m.client_id := nullif(p ->> 'client_id', '')::uuid; end if;
    if p ? 'supplier_id' then m.supplier_id := nullif(p ->> 'supplier_id', '')::uuid; end if;
    if p ? 'event_id' then m.event_id := nullif(p ->> 'event_id', '')::uuid; end if;
    if p ? 'employee_id' then m.employee_id := nullif(p ->> 'employee_id', '')::uuid; end if;
    if p ? 'beneficiary' then m.beneficiary := nullif(trim(p ->> 'beneficiary'), ''); end if;
    if p ? 'client_payment_type' and old.kind = 'client' then m.client_payment_type := nullif(p ->> 'client_payment_type', ''); end if;
    if p ? 'note' then m.note := nullif(trim(p ->> 'note'), ''); end if;
    perform public.cash_check(m);
    if old.payment_id is not null and (m.amount <> old.amount or m.op_date <> old.op_date or m.event_id is distinct from old.event_id) then
      if old.payment_created then
        update public.payments set amount_mad = m.amount, paid_on = m.op_date, event_id = m.event_id where id = old.payment_id;
      elsif m.amount <> old.amount then
        raise exception 'Ce mouvement est relié à un paiement saisi ailleurs : corrigez d''abord le paiement';
      end if;
    end if;
  end if;
  update public.cash_movements set status = m.status, op_date = m.op_date, amount = m.amount, motif = m.motif, activity = m.activity,
    client_id = m.client_id, supplier_id = m.supplier_id, event_id = m.event_id, employee_id = m.employee_id, beneficiary = m.beneficiary,
    client_payment_type = m.client_payment_type, note = m.note, payment_id = m.payment_id
  where id = m.id;
  perform public.cash_log(m.id, case when p_cancel then 'annulation' else 'correction' end, trim(p_reason), to_jsonb(old), to_jsonb(m));
  update public.cash_correction_requests set status = 'traitee', resolved_by = public.current_employee_id(), resolved_at = now(),
    resolution = trim(p_reason)
  where movement_id = m.id and status = 'en_attente';
end $$;

create or replace function public.cash_resolve_correction(p_request uuid, p_accept boolean, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare r public.cash_correction_requests; m public.cash_movements;
begin
  if not public.cash_is_manager() then raise exception 'Permission refusée'; end if;
  select * into r from public.cash_correction_requests where id = p_request;
  if not found then raise exception 'Demande introuvable'; end if;
  update public.cash_correction_requests set status = case when p_accept then 'traitee' else 'refusee' end,
    resolved_by = public.current_employee_id(), resolved_at = now(), resolution = p_note
  where id = r.id and status = 'en_attente';
  select * into m from public.cash_movements where id = r.movement_id;
  perform public.notify(r.requested_by, 'caisse', 'Caisse : correction ' || case when p_accept then 'traitée' else 'refusée' end || ' ' || m.reference,
    p_note, '/caisse/' || m.id);
end $$;

-- ---------------------------------------------------------------------
-- Comptage de fin de journée (aucun effet sur le solde)
-- ---------------------------------------------------------------------
create or replace function public.cash_submit_count(p_register uuid, p_amount numeric, p_comment text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_expected numeric; v_diff numeric; v uuid;
begin
  if not public.cash_can_access(p_register) then raise exception 'Accès refusé à cette caisse'; end if;
  if p_amount is null or p_amount < 0 then raise exception 'Indiquez le montant compté'; end if;
  v_expected := public.cash_balance(p_register);
  v_diff := p_amount - v_expected;
  if v_diff <> 0 and coalesce(trim(p_comment), '') = '' then
    raise exception 'Écart de % DH : expliquez-le dans le commentaire', v_diff;
  end if;
  insert into public.cash_counts (register_id, counted_amount, expected_amount, difference, comment, status,
    validated_at, validation_note)
  values (p_register, p_amount, v_expected, v_diff, nullif(trim(p_comment), ''), case when v_diff = 0 then 'valide' else 'soumis' end,
    case when v_diff = 0 then now() end, case when v_diff = 0 then 'Aucun écart' end)
  returning id into v;
  if v_diff <> 0 then
    perform public.cash_notify_managers('caisse', 'Caisse : écart de comptage ' || to_char(v_diff, 'FMS999G999G990D00') || ' DH',
      trim(p_comment), '/caisse/comptage');
  end if;
  return v;
end $$;

create or replace function public.cash_validate_count(p_count uuid, p_note text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.cash_is_manager() then raise exception 'Seule la direction valide un écart'; end if;
  update public.cash_counts set status = 'valide', validated_by = public.current_employee_id(), validated_at = now(), validation_note = p_note
  where id = p_count and status = 'soumis';
  if not found then raise exception 'Comptage déjà validé'; end if;
end $$;

-- ---------------------------------------------------------------------
-- Accès « Saisie caisse »
-- ---------------------------------------------------------------------
create or replace function public.cash_grant_access(p_register uuid, p_employee uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.cash_is_manager() then raise exception 'Seule la direction attribue une caisse'; end if;
  if not exists (select 1 from public.cash_registers where id = p_register) then raise exception 'Caisse introuvable'; end if;
  insert into public.cash_access (register_id, employee_id, granted_by) values (p_register, p_employee, public.current_employee_id())
  on conflict do nothing;
  insert into public.employee_permissions (employee_id, permission, granted) values (p_employee, 'cash.entry', true)
  on conflict (employee_id, permission) do update set granted = true;
  perform public.notify(p_employee, 'caisse', 'Vous avez accès à la caisse espèces', 'Menu « Caisse espèces »', '/caisse');
end $$;

create or replace function public.cash_revoke_access(p_register uuid, p_employee uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.cash_is_manager() then raise exception 'Permission refusée'; end if;
  delete from public.cash_access where register_id = p_register and employee_id = p_employee;
  if not exists (select 1 from public.cash_access where employee_id = p_employee) then
    delete from public.employee_permissions where employee_id = p_employee and permission = 'cash.entry';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Lectures pour les écrans (noms inclus, droits vérifiés)
-- ---------------------------------------------------------------------
create or replace function public.cash_form_options(p_register uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.cash_can_access(p_register) then raise exception 'Accès refusé à cette caisse'; end if;
  return jsonb_build_object(
    'clients', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by lower(name)) from public.clients), '[]'),
    'suppliers', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'can_invoice', can_invoice, 'invoice_contact',
        coalesce(invoice_contact, nullif(concat_ws(' · ', contact_name, coalesce(whatsapp, phone), email), ''))) order by lower(name))
      from public.suppliers where is_active), '[]'),
    'events', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'name', e.name, 'date', e.event_date, 'client_id', e.client_id) order by e.event_date desc)
      from public.events e where e.status <> 'annule' and e.event_date >= public.local_today() - 180), '[]'),
    'employees', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', trim(first_name || ' ' || coalesce(last_name, ''))) order by first_name)
      from public.employees where status = 'actif'), '[]'),
    'advances', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'reference', m.reference, 'amount', m.amount, 'date', m.op_date,
        'employee', (select trim(first_name || ' ' || coalesce(last_name, '')) from public.employees where id = m.employee_id),
        'returned', (select coalesce(sum(r.amount), 0) from public.cash_movements r where r.advance_id = m.id and r.status = 'definitif')) order by m.op_date)
      from public.cash_movements m where m.register_id = p_register and m.kind = 'avance' and m.status = 'definitif' and m.advance_settled_at is null), '[]')
  );
end $$;

/** Paiements clients déjà saisis (devis / factures), pas encore reliés à la caisse, pour éviter un doublon. */
create or replace function public.cash_payment_candidates(p_register uuid, p_event uuid, p_client uuid)
returns table (id uuid, paid_on date, amount_mad numeric, method text, reference text, invoice text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.cash_can_access(p_register) then raise exception 'Accès refusé à cette caisse'; end if;
  return query
  select p.id, p.paid_on, p.amount_mad, p.method, p.reference, i.number
  from public.payments p left join public.invoices i on i.id = p.invoice_id
  where (p.event_id = p_event or (p_client is not null and (i.client_id = p_client or p.event_id in (select e.id from public.events e where e.client_id = p_client))))
    and not exists (select 1 from public.cash_movements c where c.payment_id = p.id and c.status <> 'annule')
    and lower(p.method) not like 'vir%' and lower(p.method) not like 'ch%' and lower(p.method) not like 'carte%'
  order by p.paid_on desc limit 20;
end $$;

/** Journal avec noms (pour l'écran, les PDF et l'export). */
create or replace function public.cash_journal(p_register uuid, p_from date default null, p_to date default null)
returns table (
  id uuid, reference text, doc_number text, kind text, direction text, status text, op_date date, amount numeric, motif text, activity text,
  client_id uuid, client_name text, supplier_id uuid, supplier_name text, event_id uuid, event_name text, employee_id uuid, employee_name text,
  beneficiary text, client_payment_type text, payment_id uuid, advance_id uuid, advance_settled_at timestamptz,
  invoice_status text, invoice_last_request date, invoice_requests int, no_invoice_reason text, note text,
  created_by uuid, author_name text, created_at timestamptz, posted_at timestamptz, attachments int, attachment_kinds text[],
  open_correction boolean
) language plpgsql stable security definer set search_path = public as $$
begin
  if not public.cash_can_access(p_register) then raise exception 'Accès refusé à cette caisse'; end if;
  return query
  select m.id, m.reference, m.doc_number, m.kind, m.direction, m.status, m.op_date, m.amount, m.motif, m.activity,
    m.client_id, c.name, m.supplier_id, s.name, m.event_id, e.name, m.employee_id, trim(em.first_name || ' ' || coalesce(em.last_name, '')),
    m.beneficiary, m.client_payment_type, m.payment_id, m.advance_id, m.advance_settled_at,
    m.invoice_status, m.invoice_last_request, m.invoice_requests, m.no_invoice_reason, m.note,
    m.created_by, trim(au.first_name || ' ' || coalesce(au.last_name, '')), m.created_at, m.posted_at,
    (select count(*)::int from public.cash_attachments a where a.movement_id = m.id),
    (select coalesce(array_agg(distinct a.kind), '{}') from public.cash_attachments a where a.movement_id = m.id),
    exists (select 1 from public.cash_correction_requests r where r.movement_id = m.id and r.status = 'en_attente')
  from public.cash_movements m
  left join public.clients c on c.id = m.client_id
  left join public.suppliers s on s.id = m.supplier_id
  left join public.events e on e.id = m.event_id
  left join public.employees em on em.id = m.employee_id
  left join public.employees au on au.id = m.created_by
  where m.register_id = p_register and (p_from is null or m.op_date >= p_from) and (p_to is null or m.op_date <= p_to)
  order by m.op_date desc, m.created_at desc;
end $$;

/** Dépenses dont la facture est à récupérer (toutes semaines confondues), avec le contact fournisseur. */
drop function if exists public.cash_invoices_due(uuid);
create or replace function public.cash_invoices_due(p_register uuid default null)
returns table (id uuid, register_id uuid, reference text, doc_number text, op_date date, amount numeric, motif text, invoice_status text,
  invoice_last_request date, invoice_requests int, supplier_id uuid, supplier_name text, can_invoice text, invoice_contact text,
  attachments int, first_attachment uuid)
language sql stable security definer set search_path = public as $$
  select m.id, m.register_id, m.reference, m.doc_number, m.op_date, m.amount, m.motif, m.invoice_status, m.invoice_last_request, m.invoice_requests,
    m.supplier_id, s.name, s.can_invoice,
    coalesce(s.invoice_contact, nullif(concat_ws(' · ', s.contact_name, coalesce(s.whatsapp, s.phone), s.email), '')),
    (select count(*)::int from public.cash_attachments a where a.movement_id = m.id),
    (select a.id from public.cash_attachments a where a.movement_id = m.id order by a.created_at limit 1)
  from public.cash_movements m left join public.suppliers s on s.id = m.supplier_id
  where m.kind = 'depense' and m.status <> 'annule' and m.invoice_status in ('a_demander', 'demandee', 'a_verifier')
    and (p_register is null or m.register_id = p_register) and public.cash_can_access(m.register_id)
  order by s.name nulls last, m.op_date
$$;

-- ---------------------------------------------------------------------
-- Rappel de fin de semaine (jour et heure choisis dans les paramètres, heure de Casablanca)
-- ---------------------------------------------------------------------
create or replace function public.cash_weekly_reminder(p_force boolean default false)
returns int language plpgsql security definer set search_path = public as $$
declare
  st public.cash_settings;
  v_now timestamp := now() at time zone 'Africa/Casablanca';
  v_week text := to_char(v_now, 'IYYY-IW');
  v_n int; v_sup int; v_total numeric; v_check int;
  v_to uuid; k int := 0;
begin
  select * into st from public.cash_settings where id;
  if not p_force then
    if st.reminder_weekday is null or st.reminder_time is null then return 0; end if;
    if extract(isodow from v_now)::int <> st.reminder_weekday or v_now::time < st.reminder_time then return 0; end if;
  end if;
  select count(*), count(distinct supplier_id), coalesce(sum(amount), 0) into v_n, v_sup, v_total
  from public.cash_movements where kind = 'depense' and status <> 'annule' and invoice_status in ('a_demander', 'demandee');
  select count(*) into v_check from public.cash_movements where kind = 'depense' and status <> 'annule' and invoice_status = 'a_verifier';
  for v_to in
    select distinct x.id from (
      select a.employee_id as id from public.cash_access a
      union select o.employee_id from public.finance_owner o
    ) x join public.employees e on e.id = x.id where e.status = 'actif'
  loop
    insert into public.notifications (recipient_id, kind, title, body, link, dedupe_key)
    values (v_to, 'caisse', 'Rappel caisse : factures à récupérer',
      case when v_n = 0 and v_check = 0 then 'Aucune facture en attente cette semaine.'
           else format('%s dépense(s) chez %s fournisseur(s), %s DH', v_n, v_sup, to_char(v_total, 'FM999G999G990D00'))
                || case when v_check > 0 then format(' · %s à vérifier', v_check) else '' end end,
      '/caisse/factures', 'caisse-rappel:' || v_week || case when p_force then ':' || to_char(v_now, 'HH24MISS') else '' end)
    on conflict (recipient_id, dedupe_key) where dedupe_key is not null do nothing;
    k := k + 1;
  end loop;
  return k;
end $$;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'bohemia-caisse-rappel';
    perform cron.schedule('bohemia-caisse-rappel', '*/15 * * * *', 'select public.cash_weekly_reminder()');
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Exécution des fonctions
-- ---------------------------------------------------------------------
revoke execute on function public.cash_weekly_reminder(boolean) from public, anon, authenticated;
revoke execute on function public.cash_log(uuid, text, text, jsonb, jsonb) from public, anon, authenticated;
revoke execute on function public.cash_notify_managers(text, text, text, text, text) from public, anon, authenticated;
revoke execute on function public.cash_check(public.cash_movements) from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array[
    'cash_is_manager()', 'cash_can_access(uuid)', 'cash_movement_register(uuid)', 'cash_balance(uuid, date)', 'cash_suggest_invoice(uuid)',
    'cash_save(jsonb, boolean)', 'cash_post(uuid)', 'cash_delete_draft(uuid)', 'cash_close_advance(uuid)',
    'cash_add_attachment(uuid, text, text, text, text)', 'cash_remove_attachment(uuid)', 'cash_set_invoice_status(uuid, text, text)',
    'cash_request_correction(uuid, text)', 'cash_correct(uuid, jsonb, text, boolean)', 'cash_resolve_correction(uuid, boolean, text)',
    'cash_submit_count(uuid, numeric, text)', 'cash_validate_count(uuid, text)', 'cash_grant_access(uuid, uuid)', 'cash_revoke_access(uuid, uuid)',
    'cash_form_options(uuid)', 'cash_payment_candidates(uuid, uuid, uuid)', 'cash_journal(uuid, date, date)', 'cash_invoices_due(uuid)']
  loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
