-- =====================================================================
-- BOHEMIA OS : plus de sortes d'entrées dans l'agenda (chacune sa couleur)
-- rendez-vous, visite repérage, sortie pour achat, livraison, appel, rappel, note.
-- Rejouable sans risque.
-- =====================================================================
alter table public.agenda_entries drop constraint if exists agenda_entries_kind_check;
alter table public.agenda_entries add constraint agenda_entries_kind_check
  check (kind in ('rdv', 'reperage', 'achat', 'livraison', 'appel', 'rappel', 'note'));
alter table public.agenda_entries add column if not exists place text check (place is null or length(place) <= 200);
