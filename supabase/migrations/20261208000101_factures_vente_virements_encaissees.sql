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
