-- BOHEMIA OS : bulletin de paie sur le modèle Sage de la propriétaire (4 déc)
-- - Salaire de base = SMIG journalier × jours (26 = mois complet) ; SMIG mensuel réglable (Paramètres).
-- - Indemnités non imposables séparées : transport (500 DH max exonérés) et panier.
-- - Prime d'ancienneté légale (5 % dès 2 ans, 10 % 5 ans, 15 % 12 ans, 20 % 20 ans, 25 % 25 ans).
-- - Arrondi du mois : le net payé est arrondi au dirham supérieur.
-- - « Depuis le net » : le net voulu est atteint avec la base au SMIG, puis transport, puis panier, puis base au-dessus du SMIG.

alter table public.company_settings add column if not exists smig_monthly numeric(10,2) not null default 3266.10;
alter table public.employee_payroll add column if not exists panier numeric(12,2) not null default 0 check (panier >= 0);
alter table public.employee_payroll add column if not exists net_target numeric(12,2);
alter table public.payslips add column if not exists transport numeric(12,2) not null default 0;
alter table public.payslips add column if not exists panier numeric(12,2) not null default 0;
alter table public.payslips add column if not exists seniority numeric(12,2) not null default 0;
alter table public.payslips add column if not exists seniority_pct numeric(5,2) not null default 0;
alter table public.payslips add column if not exists hours numeric(6,2) not null default 191;

create or replace function public.seniority_pct(p_hire date, p_at date)
returns numeric language sql immutable as $$
  select case when p_hire is null then 0
    else (select case when y >= 25 then 25 when y >= 20 then 20 when y >= 12 then 15 when y >= 5 then 10 when y >= 2 then 5 else 0 end
          from (select extract(year from age(p_at, p_hire))::int as y) t) end
$$;

-- Répartition d'un net voulu : base, transport, panier (taux d'ancienneté p_pct appliqué à la base)
create or replace function public.payroll_from_net(p_net numeric, p_dependents int default 0, p_cnss boolean default true, p_pct numeric default 0)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare smig numeric; base numeric; n0 numeric; gap numeric; tr numeric := 0; pa numeric := 0; g numeric; cap_panier numeric;
begin
  smig := coalesce((select smig_monthly from public.company_settings limit 1), 3266.10);
  cap_panier := round(smig / 191 * 2 * 26, 2);     -- panier exonéré : 2 × SMIG horaire par jour travaillé
  base := smig;
  n0 := (public.payroll_calc(base * (1 + p_pct / 100), p_dependents, p_cnss) ->> 'net')::numeric;
  gap := p_net - n0;
  if gap <= 0 then
    g := public.payroll_gross_from_net(p_net, p_dependents, p_cnss);
    return jsonb_build_object('base_gross', round(g / (1 + p_pct / 100), 2), 'transport', 0, 'panier', 0);
  end if;
  tr := least(500, gap);
  pa := least(cap_panier, gap - tr);
  if gap - tr - pa > 0.005 then
    g := public.payroll_gross_from_net(p_net - tr - pa, p_dependents, p_cnss);
    base := g / (1 + p_pct / 100);
  end if;
  return jsonb_build_object('base_gross', round(base, 2), 'transport', round(tr, 2), 'panier', round(pa, 2));
end $$;
grant execute on function public.payroll_from_net(numeric, int, boolean, numeric) to authenticated;
grant execute on function public.seniority_pct(date, date) to authenticated;

-- Recalcul du bulletin (remplace la version précédente)
create or replace function public.payslip_refresh()
returns trigger language plpgsql security definer set search_path = public as $$
declare e public.employees; p public.employee_private; v_calc jsonb; v_net numeric; v_paid numeric; v_base numeric;
begin
  select * into e from public.employees where id = new.employee_id;
  if new.status = 'brouillon' then
    new.seniority_pct := public.seniority_pct(e.hire_date, (new.period + interval '1 month - 1 day')::date);
  end if;
  -- 26 jours = mois complet ; moins de jours = salaire au prorata
  v_base := round(new.base_gross * least(coalesce(new.days_worked, 26), 26) / 26, 2);
  new.seniority := round(v_base * new.seniority_pct / 100, 2);
  new.non_taxable := coalesce(new.transport, 0) + coalesce(new.panier, 0);
  v_calc := public.payroll_calc(v_base + new.seniority + new.bonus + new.overtime, new.dependents, new.cnss_on, new.non_taxable, new.deductions);
  v_net := (v_calc ->> 'net')::numeric;
  v_paid := ceil(v_net);
  new.calc := v_calc || jsonb_build_object('base_paid', v_base, 'arrondi', round(v_paid - v_net, 2), 'net_paid', v_paid,
    'charges_salariales', (v_calc ->> 'cnss')::numeric + (v_calc ->> 'amo')::numeric,
    'total_brut', (v_calc ->> 'gross')::numeric + new.non_taxable);
  new.updated_at := now();
  if new.status = 'brouillon' then
    select * into p from public.employee_private where employee_id = new.employee_id;
    new.info := jsonb_build_object('first_name', e.first_name, 'last_name', e.last_name, 'job_title', e.job_title,
      'hire_date', e.hire_date, 'cin', p.cin, 'cnss_number', p.cnss_number, 'rib', p.bank_rib, 'contract', p.contract_type,
      'address', p.address, 'matricule', lpad((select count(*) from public.employees x where x.created_at <= e.created_at)::text, 3, '0'));
  end if;
  return new;
end $$;

create or replace function public.payslips_prepare(p_period date)
returns int language plpgsql security definer set search_path = public as $$
declare v_period date := date_trunc('month', p_period)::date; n int;
begin
  if public.current_employee_id() is not null and not public.has_perm('finance.view') then raise exception 'Réservé à la propriétaire'; end if;
  insert into public.payslips (employee_id, period, base_gross, transport, panier, dependents, cnss_on)
  select ep.employee_id, v_period, ep.base_gross, ep.transport, ep.panier, ep.dependents, ep.cnss
  from public.employee_payroll ep join public.employees e on e.id = ep.employee_id
  where e.status = 'actif' and ep.base_gross > 0
  on conflict (employee_id, period) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
