-- BOHEMIA OS : bulletins de paie et demandes d'attestation (4 déc, demandés par la propriétaire)
-- - employee_payroll : salaire de base de chaque employé (propriétaire seule).
-- - payslips : un bulletin par employé et par mois. Calcul marocain (CNSS, AMO, frais pro, IR barème 2025).
--   Brouillon = propriétaire seule ; « publié » = l'employé voit et télécharge SON bulletin.
-- - employee_requests : attestation de travail / de salaire demandées par l'employé, générées par la propriétaire.
-- Aucun montant n'est visible par un autre employé.

-- ------------------------------------------------------------------ Salaire de chaque employé
create table if not exists public.employee_payroll (
  employee_id uuid primary key references public.employees (id) on delete cascade,
  base_gross numeric(12,2) not null default 0 check (base_gross >= 0),   -- salaire de base brut mensuel
  dependents int not null default 0 check (dependents between 0 and 6),  -- personnes à charge (IR)
  cnss boolean not null default true,                                    -- déclaré à la CNSS / AMO
  transport numeric(12,2) not null default 0 check (transport >= 0),     -- indemnité non imposable fixe
  updated_at timestamptz not null default now()
);
alter table public.employee_payroll enable row level security;
drop policy if exists payroll_owner on public.employee_payroll;
create policy payroll_owner on public.employee_payroll for all to authenticated
  using (public.has_perm('finance.view')) with check (public.has_perm('finance.view'));

-- ------------------------------------------------------------------ Calcul (une seule source de vérité)
-- Taux en vigueur (Maroc) : CNSS salarié 4,48 % plafonné à 6 000 DH ; AMO salarié 2,26 % ;
-- frais professionnels 35 % si brut imposable ≤ 6 500 DH/mois, sinon 25 %, plafond 2 916,67 DH/mois ;
-- IR barème 2025 (mensuel) ; 41,67 DH par personne à charge (6 max).
-- Employeur : CNSS 8,98 % plafonné ; allocations familiales 6,40 % ; formation pro 1,60 % ; AMO 4,11 %.
create or replace function public.payroll_calc(p_gross numeric, p_dependents int default 0, p_cnss boolean default true,
  p_non_taxable numeric default 0, p_deductions numeric default 0)
returns jsonb language plpgsql immutable as $$
declare
  g numeric := round(greatest(coalesce(p_gross, 0), 0), 2);
  cnss numeric := 0; amo numeric := 0; fp numeric; sni numeric; ir numeric; net numeric;
  e_cnss numeric := 0; e_af numeric := 0; e_tfp numeric := 0; e_amo numeric := 0;
begin
  if p_cnss then
    cnss := round(least(g, 6000) * 0.0448, 2);
    amo := round(g * 0.0226, 2);
    e_cnss := round(least(g, 6000) * 0.0898, 2);
    e_af := round(g * 0.064, 2);
    e_tfp := round(g * 0.016, 2);
    e_amo := round(g * 0.0411, 2);
  end if;
  fp := round(least(g * case when g <= 6500 then 0.35 else 0.25 end, 2916.67), 2);
  sni := greatest(g - cnss - amo - fp, 0);
  ir := case
    when sni <= 3333.33 then 0
    when sni <= 5000 then sni * 0.10 - 333.33
    when sni <= 6666.67 then sni * 0.20 - 833.33
    when sni <= 8333.33 then sni * 0.30 - 1500
    when sni <= 15000 then sni * 0.34 - 1833.33
    else sni * 0.37 - 2283.33 end;
  ir := round(greatest(ir - least(greatest(coalesce(p_dependents, 0), 0), 6) * 41.67, 0), 2);
  net := round(g - cnss - amo - ir + coalesce(p_non_taxable, 0) - coalesce(p_deductions, 0), 2);
  return jsonb_build_object(
    'gross', g, 'cnss', cnss, 'amo', amo, 'frais_pro', fp, 'net_taxable', round(sni, 2), 'ir', ir,
    'non_taxable', coalesce(p_non_taxable, 0), 'deductions', coalesce(p_deductions, 0), 'net', net,
    'employer_cnss', e_cnss, 'employer_af', e_af, 'employer_tfp', e_tfp, 'employer_amo', e_amo,
    'employer_total', e_cnss + e_af + e_tfp + e_amo);
end $$;

-- Brut nécessaire pour obtenir un net donné (recherche par dichotomie)
create or replace function public.payroll_gross_from_net(p_net numeric, p_dependents int default 0, p_cnss boolean default true)
returns numeric language plpgsql immutable as $$
declare lo numeric := 0; hi numeric := greatest(coalesce(p_net, 0), 0) * 2 + 1000; mid numeric; i int;
begin
  for i in 1..60 loop
    mid := (lo + hi) / 2;
    if (public.payroll_calc(mid, p_dependents, p_cnss) ->> 'net')::numeric < p_net then lo := mid; else hi := mid; end if;
  end loop;
  return round(hi, 2);
end $$;
grant execute on function public.payroll_calc(numeric, int, boolean, numeric, numeric) to authenticated;
grant execute on function public.payroll_gross_from_net(numeric, int, boolean) to authenticated;

-- ------------------------------------------------------------------ Bulletins
create table if not exists public.payslips (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees (id) on delete cascade,
  period date not null check (extract(day from period) = 1),            -- 1er du mois
  base_gross numeric(12,2) not null default 0,
  bonus numeric(12,2) not null default 0,          -- primes imposables
  overtime numeric(12,2) not null default 0,       -- heures supplémentaires (montant)
  non_taxable numeric(12,2) not null default 0,    -- transport, panier… (non imposable)
  deductions numeric(12,2) not null default 0,     -- avances, prêts
  days_worked numeric(5,2) not null default 26,
  dependents int not null default 0,
  cnss_on boolean not null default true,
  calc jsonb not null default '{}'::jsonb,         -- résultat de payroll_calc
  info jsonb not null default '{}'::jsonb,         -- copie : nom, CIN, CNSS, poste, embauche, RIB (au moment du bulletin)
  note text,
  status text not null default 'brouillon' check (status in ('brouillon', 'publie')),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (employee_id, period)
);
create index if not exists payslips_period_idx on public.payslips (period);
alter table public.payslips enable row level security;
drop policy if exists payslips_owner on public.payslips;
create policy payslips_owner on public.payslips for all to authenticated
  using (public.has_perm('finance.view')) with check (public.has_perm('finance.view'));
drop policy if exists payslips_self on public.payslips;
create policy payslips_self on public.payslips for select to authenticated
  using (status = 'publie' and employee_id = public.current_employee_id());

-- Recalcule un bulletin (et recopie les infos de l'employé tant qu'il est en brouillon)
create or replace function public.payslip_refresh()
returns trigger language plpgsql security definer set search_path = public as $$
declare e public.employees; p public.employee_private;
begin
  new.calc := public.payroll_calc(new.base_gross + new.bonus + new.overtime, new.dependents, new.cnss_on, new.non_taxable, new.deductions);
  new.updated_at := now();
  if new.status = 'brouillon' then
    select * into e from public.employees where id = new.employee_id;
    select * into p from public.employee_private where employee_id = new.employee_id;
    new.info := jsonb_build_object('first_name', e.first_name, 'last_name', e.last_name, 'job_title', e.job_title,
      'hire_date', e.hire_date, 'cin', p.cin, 'cnss_number', p.cnss_number, 'rib', p.bank_rib, 'contract', p.contract_type,
      'address', p.address);
  end if;
  return new;
end $$;
drop trigger if exists t_payslip_refresh on public.payslips;
create trigger t_payslip_refresh before insert or update on public.payslips for each row execute function public.payslip_refresh();

-- Prépare les bulletins d'un mois pour tous les employés actifs qui ont un salaire (sans toucher aux bulletins déjà publiés)
create or replace function public.payslips_prepare(p_period date)
returns int language plpgsql security definer set search_path = public as $$
declare v_period date := date_trunc('month', p_period)::date; n int;
begin
  if public.current_employee_id() is not null and not public.has_perm('finance.view') then raise exception 'Réservé à la propriétaire'; end if;
  insert into public.payslips (employee_id, period, base_gross, non_taxable, dependents, cnss_on)
  select ep.employee_id, v_period, ep.base_gross, ep.transport, ep.dependents, ep.cnss
  from public.employee_payroll ep join public.employees e on e.id = ep.employee_id
  where e.status = 'actif' and ep.base_gross > 0
  on conflict (employee_id, period) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.payslips_prepare(date) from public, anon;
grant execute on function public.payslips_prepare(date) to authenticated;

-- Publier : les employés voient leur bulletin et reçoivent une notification
create or replace function public.payslips_publish(p_ids uuid[])
returns int language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  if not public.has_perm('finance.view') then raise exception 'Réservé à la propriétaire'; end if;
  for r in update public.payslips set status = 'publie', published_at = now()
           where id = any(p_ids) and status = 'brouillon' returning id, employee_id, period loop
    perform public.notify(r.employee_id, 'bulletin_paie', 'Votre bulletin de paie est prêt',
      to_char(r.period, 'MM/YYYY'), '/paie/' || r.id, 'bulletin:' || r.id);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.payslips_publish(uuid[]) from public, anon;
grant execute on function public.payslips_publish(uuid[]) to authenticated;

-- Le 25 de chaque mois à 8 h : préparer les bulletins du mois et prévenir la propriétaire
create or replace function public.payslips_monthly()
returns void language plpgsql security definer set search_path = public as $$
declare n int; v_to uuid;
begin
  n := public.payslips_prepare(public.local_today());
  for v_to in select employee_id from public.finance_owner loop
    perform public.notify(v_to, 'bulletins_a_verifier', 'Bulletins de paie du mois à vérifier',
      n || ' bulletin(s) préparé(s). Vérifiez, puis publiez.', '/paie', 'bulletins:' || to_char(public.local_today(), 'YYYY-MM'));
  end loop;
end $$;
revoke execute on function public.payslips_monthly() from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'bohemia-bulletins';
    perform cron.schedule('bohemia-bulletins', '0 7 25 * *', 'select public.payslips_monthly()');
  end if;
end $$;

-- ------------------------------------------------------------------ Demandes d'attestation
create table if not exists public.employee_requests (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees (id) on delete cascade default public.current_employee_id(),
  kind text not null check (kind in ('attestation_travail', 'attestation_salaire')),
  note text check (note is null or length(note) <= 500),
  status text not null default 'en_attente' check (status in ('en_attente', 'prete', 'refusee')),
  doc jsonb not null default '{}'::jsonb,           -- contenu figé de l'attestation (nom, CIN, poste, salaire…)
  created_at timestamptz not null default now(),
  done_by uuid references public.employees (id) on delete set null,
  done_at timestamptz
);
create index if not exists employee_requests_emp_idx on public.employee_requests (employee_id, created_at desc);
alter table public.employee_requests enable row level security;
drop policy if exists ereq_read on public.employee_requests;
create policy ereq_read on public.employee_requests for select to authenticated
  using (employee_id = public.current_employee_id() or public.has_perm('finance.view') or public.is_admin());
drop policy if exists ereq_insert on public.employee_requests;
create policy ereq_insert on public.employee_requests for insert to authenticated
  with check (employee_id = public.current_employee_id() and status = 'en_attente' and doc = '{}'::jsonb);

create or replace function public.employee_request_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_to uuid; v_name text;
begin
  select trim(first_name || ' ' || coalesce(last_name, '')) into v_name from public.employees where id = new.employee_id;
  for v_to in select employee_id from public.finance_owner loop
    perform public.notify(v_to, 'demande_attestation',
      case new.kind when 'attestation_salaire' then 'Attestation de salaire demandée' else 'Attestation de travail demandée' end,
      v_name, '/demandes/' || new.id);
  end loop;
  return new;
end $$;
drop trigger if exists t_ereq_notify on public.employee_requests;
create trigger t_ereq_notify after insert on public.employee_requests for each row execute function public.employee_request_notify();

-- Générer l'attestation (propriétaire) : on fige les informations, l'employé peut l'imprimer
create or replace function public.employee_request_generate(p_id uuid, p_accept boolean default true)
returns void language plpgsql security definer set search_path = public as $$
declare r public.employee_requests; e public.employees; p public.employee_private; pay public.employee_payroll; c public.company_settings;
begin
  if not public.has_perm('finance.view') then raise exception 'Réservé à la propriétaire'; end if;
  select * into r from public.employee_requests where id = p_id for update;
  if r.id is null then raise exception 'Demande introuvable'; end if;
  if not p_accept then
    update public.employee_requests set status = 'refusee', done_by = public.current_employee_id(), done_at = now() where id = p_id;
  else
    select * into e from public.employees where id = r.employee_id;
    select * into p from public.employee_private where employee_id = r.employee_id;
    select * into pay from public.employee_payroll where employee_id = r.employee_id;
    select * into c from public.company_settings limit 1;
    update public.employee_requests set status = 'prete', done_by = public.current_employee_id(), done_at = now(),
      doc = jsonb_build_object(
        'first_name', e.first_name, 'last_name', e.last_name, 'job_title', e.job_title, 'hire_date', e.hire_date,
        'cin', p.cin, 'cnss_number', p.cnss_number, 'contract', p.contract_type,
        'gross', case when r.kind = 'attestation_salaire' then pay.base_gross end,
        'net', case when r.kind = 'attestation_salaire' and pay.base_gross is not null
                    then (public.payroll_calc(pay.base_gross, pay.dependents, pay.cnss) ->> 'net')::numeric end,
        'company', c.legal_name, 'address', c.address, 'ice', c.ice, 'rc', c.rc,
        'signatory', c.signatory, 'date', public.local_today())
    where id = p_id;
  end if;
  perform public.notify(r.employee_id, 'attestation_prete',
    case when p_accept then 'Votre attestation est prête' else 'Demande d''attestation refusée' end, null, '/demandes/' || p_id);
end $$;
revoke execute on function public.employee_request_generate(uuid, boolean) from public, anon;
grant execute on function public.employee_request_generate(uuid, boolean) to authenticated;
