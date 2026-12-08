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
