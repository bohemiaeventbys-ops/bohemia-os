-- « Le matériel revient le soir même » : le matériel d'un événement est libre pour un événement du lendemain.
alter table public.events add column if not exists retour_meme_soir boolean not null default false;

-- Créneau : sans démontage saisi, un retour le soir même finit le jour de l'événement (sinon le lendemain).
create or replace function public.event_span(p_event uuid, out d_from date, out d_to date)
language sql stable security definer set search_path = public as $$
  select least(coalesce((load_at at time zone 'Africa/Casablanca')::date, event_date - 1),
               coalesce((delivery_at at time zone 'Africa/Casablanca')::date, event_date - 1)),
         coalesce((teardown_at at time zone 'Africa/Casablanca')::date, case when retour_meme_soir then event_date else event_date + 1 end)
  from public.events where id = p_event
$$;

-- Deux événements se chevauchent… sauf si le premier rentre le soir même et que le second commence ce jour-là (la veille de sa date).
create or replace function public.events_overlap(a uuid, b uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select sa.d_from <= sb.d_to and sa.d_to >= sb.d_from
     and not (ea.retour_meme_soir and sa.d_to = sb.d_from and ea.event_date < eb.event_date)
     and not (eb.retour_meme_soir and sb.d_to = sa.d_from and eb.event_date < ea.event_date)
  from public.events ea, public.events eb, public.event_span(a) sa, public.event_span(b) sb
  where ea.id = a and eb.id = b
$$;
revoke execute on function public.events_overlap(uuid, uuid) from public, anon;
grant execute on function public.events_overlap(uuid, uuid) to authenticated;

create or replace function public.stock_available(p_item uuid, p_event uuid)
returns int language sql stable security definer set search_path = public as $$
  select greatest(0, i.qty_good - coalesce((
    select sum(ei.qty) from public.event_items ei
    join public.events e on e.id = ei.event_id
    where ei.item_id = p_item and ei.event_id <> p_event and ei.status <> 'retourne' and e.status <> 'annule'
      and public.events_overlap(e.id, p_event)
  ), 0))::int
  from public.stock_items i where i.id = p_item
$$;

-- Cas urgent (9 déc) : l'événement du 12 déc à Marrakech rentre le soir même → stands libres pour le 13.
update public.events set retour_meme_soir = true
where event_date = '2026-12-12' and status <> 'annule'
  and (coalesce(address, '') ilike '%marrak%' or coalesce(name, '') ilike '%marrak%');

insert into public.notifications (recipient_id, kind, title, body, link, dedupe_key)
select o.employee_id, 'info', '🌙 Retour le soir même',
  coalesce((select 'Marqué « retour le soir même » : ' || string_agg(e.name, ', ') || '. Son matériel est libre pour le 13.'
            from public.events e where e.event_date = '2026-12-12' and e.retour_meme_soir),
           'Aucun événement du 12 déc à Marrakech trouvé : ouvrez son Matériel et touchez « 🌙 Le matériel revient le soir même ».'),
  '/semaine', 'retour-meme-soir-12dec'
from public.finance_owner o
on conflict do nothing;
