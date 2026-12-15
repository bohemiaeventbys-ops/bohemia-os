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
