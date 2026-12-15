-- 15 déc : refonte de l'interface.
-- 1) Rapprochement bancaire : une opération du relevé peut régler une ou plusieurs factures d'achat (montant affecté par facture).
-- 2) Kiosque hors connexion : le pointage gardé sur le kiosque est envoyé au retour du réseau, à l'heure où il a été fait.

create table if not exists public.bank_allocations (
  id uuid primary key default gen_random_uuid(),
  bank_line_id uuid not null references public.bank_lines (id) on delete cascade,
  expense_id uuid not null references public.expenses (id) on delete cascade,
  amount numeric(12, 2) not null check (amount > 0),
  created_by uuid references public.employees (id) on delete set null default public.current_employee_id(),
  created_at timestamptz not null default now()
);
create index if not exists bank_allocations_line_idx on public.bank_allocations (bank_line_id);
create index if not exists bank_allocations_expense_idx on public.bank_allocations (expense_id);
alter table public.bank_allocations enable row level security;
drop policy if exists bank_allocations_owner on public.bank_allocations;
create policy bank_allocations_owner on public.bank_allocations for all to authenticated
  using ((select public.has_perm('finance.view'))) with check ((select public.has_perm('finance.view')));

-- Pointage fait sur le kiosque sans réseau : mêmes contrôles que kiosk_punch (poste, wifi, PIN, ordre des pointages),
-- puis l'heure est remise à celle de l'appui (même jour, 12 h au plus, jamais dans le futur) et la journée recalculée.
create or replace function public.kiosk_punch_offline(p_token text, p_employee uuid, p_pin text, p_kind public.punch_kind, p_at timestamptz,
  p_ip text default null, p_motif text default null)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_res jsonb;
  v_today date := public.local_today();
  v_id uuid;
begin
  if p_at is null or p_at > now() + interval '2 minutes' or p_at < now() - interval '12 hours'
     or (p_at at time zone 'Africa/Casablanca')::date <> v_today then
    return jsonb_build_object('ok', false, 'error', 'Pointage hors connexion trop ancien : demandez à la direction de le corriger.');
  end if;
  v_res := public.kiosk_punch(p_token, p_employee, p_pin, p_kind, p_ip, p_motif, null);
  if coalesce((v_res ->> 'ok')::boolean, false) then
    select id into v_id from public.time_punches
    where employee_id = p_employee and work_date = v_today and not voided and kind = p_kind
    order by created_at desc limit 1;
    update public.time_punches set punched_at = least(p_at, now()),
      note = trim(both ' ' from coalesce(note, '') || ' (enregistré hors connexion)')
    where id = v_id;
    perform public.recompute_attendance_day(p_employee, v_today);
    v_res := v_res || jsonb_build_object('at', least(p_at, now()), 'offline', true);
  end if;
  return v_res;
end $$;
revoke execute on function public.kiosk_punch_offline(text, uuid, text, public.punch_kind, timestamptz, text, text) from public, anon, authenticated;
grant execute on function public.kiosk_punch_offline(text, uuid, text, public.punch_kind, timestamptz, text, text) to service_role;
