-- 21 déc : l'adresse internet du bureau change souvent (box qui change d'adresse), et la propriétaire est
-- loin : plus personne ne pouvait pointer depuis le 12 déc (3 demandes de wifi en attente).
-- 1) Les demandes en attente sont acceptées (elle l'a demandé : « arrange ça sans que je fasse quelque chose »).
-- 2) Désormais, quand DEUX collègues différents demandent le même wifi dans les 12 heures, il est ajouté tout seul :
--    deux personnes sur la même adresse = même lieu (chez soi, chacun a sa propre adresse). La direction est prévenue.
alter table public.wifi_requests add column if not exists requesters uuid[] not null default '{}';
update public.wifi_requests set requesters = array[employee_id] where requesters = '{}';

-- 1) demandes en attente acceptées
update public.company_settings set office_ips = array(
  select distinct x from unnest(office_ips || array(select network from public.wifi_requests where status = 'en_attente')) x
) where true;
update public.wifi_requests set status = 'acceptee', decided_at = now() where status = 'en_attente';

-- 2) accord automatique au 2e collègue
create or replace function public.wifi_request(p_employee uuid, p_network text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_name text; v_to uuid; v_id uuid; v_req uuid[]; v_n int;
begin
  if coalesce(trim(p_network), '') = '' then return jsonb_build_object('ok', false, 'error', 'Adresse introuvable. Réessayez.'); end if;
  if exists (select 1 from public.company_settings where p_network = any (office_ips)) then
    return jsonb_build_object('ok', true, 'already', true);
  end if;
  select trim(first_name || ' ' || coalesce(last_name, '')) into v_name from public.employees where id = p_employee and status = 'actif';
  if v_name is null then return jsonb_build_object('ok', false, 'error', 'Compte inactif.'); end if;
  -- une demande trop ancienne (plus de 12 h) repart de zéro
  update public.wifi_requests set requesters = '{}'
  where network = p_network and status = 'en_attente' and created_at < now() - interval '12 hours';
  insert into public.wifi_requests (employee_id, network, requesters) values (p_employee, p_network, array[p_employee])
  on conflict (network) where status = 'en_attente' do update
    set created_at = now(),
        requesters = array(select distinct x from unnest(wifi_requests.requesters || array[p_employee]) x)
  returning id, requesters into v_id, v_req;
  v_n := coalesce(cardinality(v_req), 0);

  if v_n >= 2 then
    update public.wifi_requests set status = 'acceptee', decided_at = now() where id = v_id;
    update public.company_settings set office_ips = array(select distinct x from unnest(office_ips || array[p_network]) x) where true;
    for v_to in select unnest(v_req) loop
      perform public.notify(v_to, 'wifi_demande', '📶 Wifi du bureau reconnu : vous pouvez pointer', null, '/semaine', 'wifi-ok-' || v_id || '-' || v_to);
    end loop;
    for v_to in
      select distinct x from (
        select employee_id as x from public.finance_owner
        union select e.id from public.employees e where e.status = 'actif' and e.role = 'admin'
      ) t join public.employees e2 on e2.id = t.x and e2.status = 'actif'
    loop
      perform public.notify(v_to, 'wifi_demande', '📶 Nouveau wifi du bureau ajouté tout seul',
        format('%s personnes l''ont demandé ensemble (dont %s). Rien à faire.', v_n, v_name), '/parametres/kiosques', 'wifi-auto-' || v_id);
    end loop;
    return jsonb_build_object('ok', true, 'accepted', true);
  end if;

  for v_to in
    select distinct x from (
      select employee_id as x from public.finance_owner
      union select e.id from public.employees e where e.status = 'actif' and e.role = 'admin'
    ) t join public.employees e2 on e2.id = t.x and e2.status = 'actif'
  loop
    perform public.notify(v_to, 'wifi_demande', format('📶 %s demande d''ajouter le wifi du bureau', v_name),
      'Touchez pour accepter. Il sera ajouté tout seul si un 2e collègue fait la même demande.', '/parametres/kiosques', 'wifi-' || v_id);
  end loop;
  return jsonb_build_object('ok', true, 'waiting', true);
end $$;
revoke execute on function public.wifi_request(uuid, text) from public, anon, authenticated;
grant execute on function public.wifi_request(uuid, text) to service_role;
