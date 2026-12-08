-- BOHEMIA OS : un employé au bureau dont le wifi n'est pas reconnu peut demander l'ajout de ce wifi (8 déc).
-- La propriétaire accepte d'un geste (depuis son téléphone, n'importe où) : le réseau est ajouté à office_ips.
create table if not exists public.wifi_requests (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees (id) on delete cascade,
  network text not null,
  status text not null default 'en_attente' check (status in ('en_attente', 'acceptee', 'refusee')),
  created_at timestamptz not null default now(),
  decided_by uuid references public.employees (id) on delete set null,
  decided_at timestamptz
);
create unique index if not exists wifi_requests_pending on public.wifi_requests (network) where status = 'en_attente';
alter table public.wifi_requests enable row level security;
drop policy if exists wifi_requests_read on public.wifi_requests;
create policy wifi_requests_read on public.wifi_requests for select to authenticated
  using ((select public.has_perm('settings.manage')) or employee_id = (select public.current_employee_id()));

-- Appelée par le serveur seulement (qui lit l'adresse réseau réelle et l'employé connecté)
create or replace function public.wifi_request(p_employee uuid, p_network text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_name text; v_to uuid; v_id uuid;
begin
  if coalesce(trim(p_network), '') = '' then return jsonb_build_object('ok', false, 'error', 'Adresse introuvable. Réessayez.'); end if;
  if exists (select 1 from public.company_settings where p_network = any (office_ips)) then
    return jsonb_build_object('ok', true, 'already', true);
  end if;
  select trim(first_name || ' ' || coalesce(last_name, '')) into v_name from public.employees where id = p_employee and status = 'actif';
  if v_name is null then return jsonb_build_object('ok', false, 'error', 'Compte inactif.'); end if;
  insert into public.wifi_requests (employee_id, network) values (p_employee, p_network)
  on conflict (network) where status = 'en_attente' do update set created_at = now()
  returning id into v_id;
  for v_to in
    select distinct x from (
      select employee_id as x from public.finance_owner
      union select e.id from public.employees e where e.status = 'actif' and e.role = 'admin'
    ) t join public.employees e2 on e2.id = t.x and e2.status = 'actif'
  loop
    perform public.notify(v_to, 'wifi_demande', format('📶 %s demande d''ajouter le wifi du bureau', v_name),
      'Touchez pour accepter (si la personne est bien au bureau).', '/parametres/kiosques', 'wifi-' || v_id);
  end loop;
  return jsonb_build_object('ok', true);
end $$;
revoke execute on function public.wifi_request(uuid, text) from public, anon, authenticated;
grant execute on function public.wifi_request(uuid, text) to service_role;

create or replace function public.wifi_decide(p_id uuid, p_ok boolean)
returns void language plpgsql security definer set search_path = public as $$
declare r public.wifi_requests;
begin
  if not public.has_perm('settings.manage') then raise exception 'Permission refusée'; end if;
  select * into r from public.wifi_requests where id = p_id for update;
  if r.id is null or r.status <> 'en_attente' then return; end if;
  update public.wifi_requests set status = case when p_ok then 'acceptee' else 'refusee' end,
    decided_by = public.current_employee_id(), decided_at = now() where id = p_id;
  if p_ok then
    update public.company_settings set office_ips = array(select distinct unnest(office_ips || array[r.network])) where true;
    perform public.notify(r.employee_id, 'wifi_demande', '📶 Wifi du bureau ajouté : vous pouvez pointer', null, '/semaine', 'wifi-ok-' || r.id);
  end if;
end $$;
revoke execute on function public.wifi_decide(uuid, boolean) from public, anon;
grant execute on function public.wifi_decide(uuid, boolean) to authenticated;
