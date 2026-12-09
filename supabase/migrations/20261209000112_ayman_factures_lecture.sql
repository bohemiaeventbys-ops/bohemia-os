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
