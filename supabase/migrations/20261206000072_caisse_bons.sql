-- Caisse espèces : bon (photo ou PDF) joint à chaque ligne. Propriétaire seule.
alter table public.bank_lines add column if not exists attachment_path text;
insert into storage.buckets (id, name, public, file_size_limit) values ('cash-docs', 'cash-docs', false, 10485760)
on conflict (id) do nothing;
