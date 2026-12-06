-- Confirmé le 6 déc : 2 barres lumineuses, 1 miroir.
update public.stock_items set qty_good = 2, notes = null where upper(code) = 'LUM-01';
update public.stock_items set qty_good = 1, notes = null where upper(code) = 'MIR-01';
