-- Demandes : sortie / demi-journée / congé avec heures (de … à …) et justificatif
alter table public.leave_requests
  add column if not exists start_time time,
  add column if not exists end_time time,
  add column if not exists attachment_path text;
alter table public.leave_requests drop constraint if exists leave_requests_times_chk;
alter table public.leave_requests add constraint leave_requests_times_chk
  check ((start_time is null and end_time is null) or (start_time is not null and end_time is not null and end_time > start_time));

insert into storage.buckets (id, name, public, file_size_limit) values ('leave-docs', 'leave-docs', false, 10485760)
on conflict (id) do nothing;

create or replace function public.leave_after_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_to uuid;
  v_name text;
  v_when text;
begin
  select trim(first_name || ' ' || last_name) into v_name from public.employees where id = new.employee_id;
  v_when := case when new.start_date = new.end_date then to_char(new.start_date, 'DD/MM/YYYY')
    else to_char(new.start_date, 'DD/MM') || ' → ' || to_char(new.end_date, 'DD/MM/YYYY') end
    || case when new.start_time is not null then ' · ' || to_char(new.start_time, 'HH24"h"MI') || ' → ' || to_char(new.end_time, 'HH24"h"MI') else ' · journée' end
    || case when new.attachment_path is not null then ' · 📎' else '' end;
  if tg_op = 'INSERT' and new.status = 'en_attente' then
    for v_to in
      select e.id from public.employees e where e.status = 'actif' and (e.role = 'admin'
        or exists (select 1 from public.employee_permissions ep where ep.employee_id = e.id and ep.permission = 'leaves.manage' and ep.granted))
      union
      select dm.employee_id from public.department_managers dm join public.employees x on x.id = new.employee_id where dm.department_id = x.department_id
    loop
      perform public.notify(v_to, 'conge_en_attente', 'Demande : ' || v_name, v_when, '/conges?vue=validation');
    end loop;
  elsif tg_op = 'UPDATE' and new.status is distinct from old.status and new.status in ('validee', 'refusee') then
    perform public.notify(new.employee_id, 'conge_' || new.status,
      'Votre demande du ' || to_char(new.start_date, 'DD/MM') || ' a été ' || case when new.status = 'validee' then 'validée' else 'refusée' end,
      new.review_comment, '/conges');
  end if;
  return new;
end $$;
