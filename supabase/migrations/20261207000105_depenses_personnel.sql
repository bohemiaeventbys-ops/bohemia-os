-- =====================================================================
-- BOHEMIA OS : dépenses du personnel + factures fournisseurs à réclamer
-- - Chaque employé (ex. Aymane) saisit SES dépenses, joint le ticket, coche « facture à réclamer ».
-- - Il ne voit que ses propres lignes (jamais la caisse ni les autres).
-- - La propriétaire valide ou refuse. Après validation, plus de modification par l'employé :
--   une correction passe par la propriétaire, avec un motif, et reste tracée (avant / après).
-- - Rappel chaque lundi 9 h : factures encore à réclamer depuis plus de 7 jours.
-- Rejouable.
-- =====================================================================

insert into storage.buckets (id, name, public, file_size_limit) values ('expense-docs', 'expense-docs', false, 15728640)
on conflict (id) do nothing;

create table if not exists public.staff_expenses (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees (id) on delete cascade default public.current_employee_id(),
  spent_on date not null default public.local_today(),
  label text not null check (length(trim(label)) > 0 and length(label) <= 300),
  supplier text,
  amount numeric(12, 2) not null check (amount > 0 and amount < 1000000),
  paid_with text not null default 'especes' check (paid_with in ('especes', 'carte', 'perso', 'virement')),
  event_id uuid references public.events (id) on delete set null,
  ticket_path text,
  invoice_status text not null default 'pas_besoin' check (invoice_status in ('pas_besoin', 'a_reclamer', 'recue')),
  invoice_path text,
  invoice_received_at timestamptz,
  status text not null default 'soumise' check (status in ('soumise', 'validee', 'refusee')),
  decided_by uuid references public.employees (id) on delete set null,
  decided_at timestamptz,
  decision_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists staff_expenses_emp_idx on public.staff_expenses (employee_id, spent_on desc);
create index if not exists staff_expenses_invoice_idx on public.staff_expenses (invoice_status) where invoice_status = 'a_reclamer';
alter table public.staff_expenses enable row level security;

drop policy if exists sexp_read on public.staff_expenses;
create policy sexp_read on public.staff_expenses for select to authenticated
  using (employee_id = public.current_employee_id() or public.has_perm('finance.view'));
drop policy if exists sexp_insert on public.staff_expenses;
create policy sexp_insert on public.staff_expenses for insert to authenticated
  with check (employee_id = public.current_employee_id() and status = 'soumise');
-- L'employé ne modifie que ses lignes encore « soumise » ; la propriétaire passe par les fonctions
drop policy if exists sexp_update on public.staff_expenses;
create policy sexp_update on public.staff_expenses for update to authenticated
  using (employee_id = public.current_employee_id() and status = 'soumise')
  with check (employee_id = public.current_employee_id() and status = 'soumise');
drop policy if exists sexp_delete on public.staff_expenses;
create policy sexp_delete on public.staff_expenses for delete to authenticated
  using (employee_id = public.current_employee_id() and status = 'soumise');

drop trigger if exists t_audit on public.staff_expenses;
create trigger t_audit after insert or update or delete on public.staff_expenses for each row execute function public.audit_trigger();

-- Corrections après validation : jamais effacées
create table if not exists public.staff_expense_corrections (
  id uuid primary key default gen_random_uuid(),
  expense_id uuid not null references public.staff_expenses (id) on delete cascade,
  field text not null,
  before_value text,
  after_value text,
  reason text not null check (length(trim(reason)) > 0),
  by_employee uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now()
);
alter table public.staff_expense_corrections enable row level security;
drop policy if exists sexpc_read on public.staff_expense_corrections;
create policy sexpc_read on public.staff_expense_corrections for select to authenticated
  using (public.has_perm('finance.view') or exists (select 1 from public.staff_expenses e where e.id = expense_id and e.employee_id = public.current_employee_id()));

-- Garde-fou : une dépense validée ne change plus, sauf facture reçue et corrections tracées
create or replace function public.staff_expense_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if old.status = 'validee' and current_setting('bohemia.expense_correction', true) is distinct from 'on'
     and (new.amount, new.label, new.spent_on, new.employee_id, new.paid_with) is distinct from (old.amount, old.label, old.spent_on, old.employee_id, old.paid_with) then
    raise exception 'Dépense validée : passez par « Corriger » (motif obligatoire).';
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists t_guard on public.staff_expenses;
create trigger t_guard before update on public.staff_expenses for each row execute function public.staff_expense_guard();

create or replace function public.staff_expense_decide(p_id uuid, p_ok boolean, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare e public.staff_expenses;
begin
  if not public.has_perm('finance.view') then raise exception 'Permission refusée'; end if;
  select * into e from public.staff_expenses where id = p_id for update;
  if e.id is null then raise exception 'Dépense introuvable'; end if;
  if e.status <> 'soumise' then raise exception 'Déjà décidée'; end if;
  update public.staff_expenses set status = case when p_ok then 'validee' else 'refusee' end, decided_by = public.current_employee_id(), decided_at = now(),
    decision_note = nullif(trim(p_note), '') where id = p_id;
  perform public.notify(e.employee_id, 'depense', case when p_ok then 'Dépense validée' else 'Dépense refusée' end,
    e.label || coalesce(' : ' || nullif(trim(p_note), ''), ''), '/depenses', 'depense-' || p_id);
end $$;

create or replace function public.staff_expense_correct(p_id uuid, p_amount numeric, p_label text, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare e public.staff_expenses;
begin
  if not public.has_perm('finance.view') then raise exception 'Permission refusée'; end if;
  if length(trim(coalesce(p_reason, ''))) = 0 then raise exception 'Motif obligatoire'; end if;
  select * into e from public.staff_expenses where id = p_id for update;
  if e.id is null then raise exception 'Dépense introuvable'; end if;
  perform set_config('bohemia.expense_correction', 'on', true);
  if p_amount is not null and p_amount <> e.amount then
    insert into public.staff_expense_corrections (expense_id, field, before_value, after_value, reason) values (p_id, 'montant', e.amount::text, p_amount::text, trim(p_reason));
    update public.staff_expenses set amount = p_amount where id = p_id;
  end if;
  if nullif(trim(p_label), '') is not null and trim(p_label) <> e.label then
    insert into public.staff_expense_corrections (expense_id, field, before_value, after_value, reason) values (p_id, 'libellé', e.label, trim(p_label), trim(p_reason));
    update public.staff_expenses set label = trim(p_label) where id = p_id;
  end if;
  perform set_config('bohemia.expense_correction', 'off', true);
end $$;

-- Facture reçue (l'employé pour ses lignes, ou la propriétaire)
create or replace function public.staff_expense_invoice(p_id uuid, p_path text)
returns void language plpgsql security definer set search_path = public as $$
declare e public.staff_expenses;
begin
  select * into e from public.staff_expenses where id = p_id for update;
  if e.id is null or not (e.employee_id = public.current_employee_id() or public.has_perm('finance.view')) then raise exception 'Permission refusée'; end if;
  update public.staff_expenses set invoice_status = 'recue', invoice_received_at = now(), invoice_path = coalesce(p_path, invoice_path) where id = p_id;
end $$;

revoke execute on function public.staff_expense_decide(uuid, boolean, text) from public, anon;
revoke execute on function public.staff_expense_correct(uuid, numeric, text, text) from public, anon;
revoke execute on function public.staff_expense_invoice(uuid, text) from public, anon;
grant execute on function public.staff_expense_decide(uuid, boolean, text) to authenticated;
grant execute on function public.staff_expense_correct(uuid, numeric, text, text) to authenticated;
grant execute on function public.staff_expense_invoice(uuid, text) to authenticated;

-- Rappel hebdomadaire : factures à réclamer depuis plus de 7 jours (employé concerné + propriétaire)
create or replace function public.invoice_claim_reminders()
returns int language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; v_week text := to_char(now(), 'IYYY-IW');
begin
  for r in select employee_id, count(*) c from public.staff_expenses
           where invoice_status = 'a_reclamer' and status <> 'refusee' and created_at < now() - interval '7 days' group by employee_id loop
    perform public.notify(r.employee_id, 'facture_a_reclamer', r.c || ' facture(s) fournisseur à réclamer',
      'Demandez la facture au fournisseur puis touchez « Facture reçue ».', '/depenses?vue=factures', 'fact-' || v_week);
    n := n + 1;
  end loop;
  for r in select o.employee_id, (select count(*) from public.staff_expenses where invoice_status = 'a_reclamer' and status <> 'refusee') c
           from public.finance_owner o loop
    if r.c > 0 then
      perform public.notify(r.employee_id, 'facture_a_reclamer', r.c || ' facture(s) fournisseur à réclamer', null, '/depenses?vue=factures', 'fact-owner-' || v_week);
    end if;
  end loop;
  return n;
end $$;
revoke execute on function public.invoice_claim_reminders() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('bohemia-factures') where exists (select 1 from cron.job where jobname = 'bohemia-factures');
    perform cron.schedule('bohemia-factures', '0 8 * * 1', 'select public.invoice_claim_reminders()');
  end if;
end $$;
