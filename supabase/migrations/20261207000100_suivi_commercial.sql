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
