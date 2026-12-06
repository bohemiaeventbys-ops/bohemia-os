-- Vente d'un anniversaire à partir du total du devis (hors formule) :
-- activités choisies comptées au prix catalogue, le reste en « Setup / décoration », avance enregistrée.
-- Saisie : page /ventes-anniversaires (propriétaire).
create or replace function public.record_birthday_sale(p_event uuid, p_total numeric, p_advance numeric default 0)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_n int := 1;
  v_ev public.events;
  v_q uuid;
  v_act numeric := 0;
  v_rest numeric;
  v_i int := 0;
  r record;
begin
  if p_total is null or p_total <= 0 then return 'total_invalide'; end if;
  if not public.has_perm('finance.view') then raise exception 'Permission refusée'; end if;
  select * into v_ev from public.events where id = p_event;
  if v_ev.id is null then return 'introuvable'; end if;

  -- Un autre devis accepté existe déjà : on ne double pas la vente
  if exists (select 1 from public.quotes where event_id = v_ev.id and status = 'accepte' and title <> 'Total anniversaire') then
    if exists (select 1 from public.quotes where event_id = v_ev.id and status = 'accepte' and total_mad = p_total) then
      v_q := null; -- même total déjà là
    else
      return 'autre_devis_accepte';
    end if;
  else
    update public.quotes set status = 'annule' where event_id = v_ev.id and title = 'Total anniversaire' and status <> 'annule';
    insert into public.quotes (event_id, client_id, title, status, vat_rate, deposit_pct, decided_at, intro, created_by)
    values (v_ev.id, v_ev.client_id, 'Total anniversaire', 'accepte', 0,
      least(100, greatest(0, round(coalesce(p_advance, 0) * 100 / p_total, 2))), now(),
      'Total du devis donné par la direction (hors formule).', null)
    returning id into v_q;
    for r in
      select a.name, a.emoji, a.category, ea.qty,
        case when a.flat then coalesce(a.price, 0)
             when a.category = 'atelier' then coalesce(a.price, 0) * ea.qty
             when a.category = 'stand' then coalesce(a.price, 0) + greatest(0, ea.qty - 20) * a.per_person
             else coalesce(a.price, 0) end as amount
      from public.event_activities ea join public.activity_catalog a on a.code = ea.code
      where ea.event_id = v_ev.id order by a.sort_order
    loop
      if r.amount > 0 then
        v_i := v_i + 1;
        insert into public.quote_lines (quote_id, section, label, qty, unit_price, sort_order)
        values (v_q, 'Activités', trim(coalesce(r.emoji || ' ', '') || r.name)
          || case when r.category in ('stand', 'atelier') then ' (' || r.qty || ' pers.)' else '' end, 1, r.amount, v_i);
        v_act := v_act + r.amount;
      end if;
    end loop;
    v_rest := p_total - v_act;
    if v_rest > 0 then
      insert into public.quote_lines (quote_id, section, label, qty, unit_price, sort_order)
      values (v_q, 'Setup / décoration', 'Setup, décoration et installation', 1, v_rest, 0);
    elsif v_rest < 0 then
      -- activités plus chères que le total : on garde le total donné (remise)
      update public.quotes set discount_mad = -v_rest where id = v_q;
    end if;
    perform public.quote_recompute(v_q);
  end if;

  if coalesce(p_advance, 0) > 0 then
    delete from public.payments where event_id = v_ev.id and invoice_id is null and note = 'Avance (total anniversaire)';
    insert into public.payments (event_id, amount_mad, method, note, created_by)
    values (v_ev.id, p_advance, 'À préciser', 'Avance (total anniversaire)', null);
  end if;
  return case when v_n > 1 then 'ok_plusieurs' when v_q is null then 'ok_deja' when v_rest < 0 then 'ok_remise' else 'ok' end;
end $$;
revoke execute on function public.record_birthday_sale(uuid, numeric, numeric) from public, anon;
grant execute on function public.record_birthday_sale(uuid, numeric, numeric) to authenticated;
