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
