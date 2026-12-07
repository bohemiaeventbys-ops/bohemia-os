-- La propriétaire peut supprimer un article du stock
drop policy if exists items_delete on public.stock_items;
create policy items_delete on public.stock_items for delete to authenticated using (public.has_perm('finance.view'));
