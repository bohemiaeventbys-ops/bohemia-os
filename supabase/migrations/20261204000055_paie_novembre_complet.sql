-- Novembre 2026 : la propriétaire veut le net complet (sans prorata) pour les employés entrés le 10 novembre.
update public.payslips s set days_worked = 26
from public.employees e
where e.id = s.employee_id and s.period = '2026-11-01' and e.hire_date = '2026-11-10' and s.days_worked < 26;
