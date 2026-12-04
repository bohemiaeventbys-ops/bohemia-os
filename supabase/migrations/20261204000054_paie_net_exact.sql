-- Paie (4 déc) : le net donné par la propriétaire est EXACTEMENT le « Net à payer » en bas du bulletin.
-- Chaque bulletin garde son net voulu (net_target). Au calcul : base au SMIG (au prorata des jours),
-- prime d'ancienneté du mois, transport puis panier (non imposables), puis base au-dessus du SMIG ;
-- les centimes qui restent vont dans le panier, pour tomber juste. Mois incomplet : net voulu × jours / 26.
-- Sans net voulu (vide) : calcul classique à partir de la base saisie.

alter table public.payslips add column if not exists net_target numeric(12,2);

create or replace function public.payslip_refresh()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  e public.employees; p public.employee_private; v_calc jsonb; v_net numeric; v_paid numeric; v_base numeric;
  smig numeric; d numeric; f numeric; pct numeric; target numeric; n0 numeric; gap numeric; tr numeric; pa numeric; g numeric; extra numeric; res numeric;
begin
  select * into e from public.employees where id = new.employee_id;
  if new.status = 'brouillon' then
    new.seniority_pct := public.seniority_pct(e.hire_date, (new.period + interval '1 month - 1 day')::date);
  end if;
  d := least(coalesce(new.days_worked, 26), 26);
  f := d / 26;
  pct := coalesce(new.seniority_pct, 0);

  if new.net_target is not null and new.net_target > 0 then
    smig := coalesce((select smig_monthly from public.company_settings limit 1), 3266.10);
    extra := coalesce(new.bonus, 0) + coalesce(new.overtime, 0);   -- primes : en plus du net voulu
    target := round(new.net_target * f, 2) + extra;
    v_base := round(smig * f, 2);
    n0 := (public.payroll_calc(v_base * (1 + pct / 100) + extra, new.dependents, new.cnss_on) ->> 'net')::numeric;
    tr := 0; pa := 0;
    if target <= n0 then
      g := public.payroll_gross_from_net(target, new.dependents, new.cnss_on);
      v_base := round(greatest(g - extra, 0) / (1 + pct / 100), 2);
    else
      gap := target - n0;
      tr := least(round(500 * f, 2), gap);
      pa := least(round(smig / 191 * 2 * d, 2), gap - tr);
      if gap - tr - pa > 0.005 then
        g := public.payroll_gross_from_net(target - tr - pa, new.dependents, new.cnss_on);
        v_base := round(greatest(g - extra, 0) / (1 + pct / 100), 2);
      end if;
    end if;
    -- Ajuster au centime près avec le panier (puis le transport)
    for i in 1..3 loop
      res := target - (public.payroll_calc(v_base + round(v_base * pct / 100, 2) + extra, new.dependents, new.cnss_on, tr + pa) ->> 'net')::numeric;
      exit when res = 0;
      if pa + res >= 0 then pa := pa + res; else tr := greatest(tr + pa + res, 0); pa := 0; end if;
    end loop;
    new.transport := round(tr, 2);
    new.panier := round(pa, 2);
    new.base_gross := case when f > 0 then round(v_base / f, 2) else v_base end;
  else
    v_base := round(new.base_gross * f, 2);
  end if;

  new.seniority := round(v_base * pct / 100, 2);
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

-- Les nouveaux bulletins prennent le net voulu de l'employé
create or replace function public.payslips_prepare_for(p_period date, p_employee uuid)
returns int language plpgsql security definer set search_path = public as $$
declare v_period date := date_trunc('month', p_period)::date; n int;
begin
  if public.current_employee_id() is not null and not public.has_perm('finance.view') then raise exception 'Réservé à la propriétaire'; end if;
  insert into public.payslips (employee_id, period, base_gross, transport, panier, dependents, cnss_on, days_worked, net_target)
  select ep.employee_id, v_period, ep.base_gross, ep.transport, ep.panier, ep.dependents, ep.cnss,
         public.payroll_days_in_month(e.hire_date, v_period), ep.net_target
  from public.employee_payroll ep join public.employees e on e.id = ep.employee_id
  where e.status = 'actif' and (ep.base_gross > 0 or ep.net_target > 0)
    and (p_employee is null or e.id = p_employee)
    and (e.hire_date is null or e.hire_date <= (v_period + interval '1 month - 1 day')::date)
  on conflict (employee_id, period) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- Refaire tous les bulletins déjà préparés avec le net voulu de chacun (et les jours selon la date d'entrée)
update public.payslips s set
  net_target = ep.net_target,
  days_worked = case when s.status = 'brouillon' then public.payroll_days_in_month(e.hire_date, s.period) else s.days_worked end
from public.employee_payroll ep, public.employees e
where ep.employee_id = s.employee_id and e.id = s.employee_id and ep.net_target is not null;
